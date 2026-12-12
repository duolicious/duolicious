from collections.abc import Iterable

from serviceshared.database.tx import Tx


async def lock_people_by_id(tx: Tx, person_ids: Iterable[int | None]) -> None:
    await tx.execute(
        """
        SELECT 1 FROM person
        WHERE id = ANY(%(person_ids)s)
        ORDER BY id
        FOR NO KEY UPDATE
        """,
        dict(person_ids=list(person_ids)),
    )


async def lock_people_by_uuid(tx: Tx, uuids: Iterable[str]) -> None:
    await tx.execute(
        """
        SELECT 1 FROM person
        WHERE uuid = ANY(
            ARRAY(SELECT uuid_or_null(uuid) FROM unnest(%(uuids)s::text[]) AS uuid)
        )
        ORDER BY id
        FOR NO KEY UPDATE
        """,
        dict(uuids=list(uuids)),
    )
