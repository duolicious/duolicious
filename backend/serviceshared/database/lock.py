from collections.abc import Iterable
from typing import Literal
from uuid import UUID

from serviceshared.database.tx import Tx

LockStrength = Literal['FOR NO KEY UPDATE', 'FOR UPDATE']


async def lock_people(
    tx: Tx,
    *,
    ids: Iterable[int | None] = (),
    uuids: Iterable[UUID] = (),
    strength: LockStrength = 'FOR NO KEY UPDATE',
) -> None:
    person_ids = [id for id in ids if id is not None]
    person_uuids = list(uuids)

    conditions = []

    if person_ids:
        conditions.append('id = ANY(%(ids)s::int[])')

    if person_uuids:
        conditions.append('uuid = ANY(%(uuids)s::uuid[])')

    if not conditions:
        return

    await tx.execute(
        f"""
        SELECT 1 FROM person
        WHERE {' OR '.join(conditions)}
        ORDER BY id
        {strength}
        """,
        dict(ids=person_ids, uuids=person_uuids),
    )
