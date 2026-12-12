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
    params = dict(
        ids=[id for id in ids if id is not None],
        uuids=list(uuids),
    )

    conditions = [
        condition
        for key, condition in [
            ('ids', 'id = ANY(%(ids)s::int[])'),
            ('uuids', 'uuid = ANY(%(uuids)s::uuid[])'),
        ]
        if params[key]
    ]

    if not conditions:
        return

    await tx.execute(
        f"""
        SELECT 1 FROM person
        WHERE {' OR '.join(conditions)}
        ORDER BY id
        {strength}
        """,
        params,
    )
