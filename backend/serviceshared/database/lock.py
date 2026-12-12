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
    await tx.execute(
        f"""
        SELECT 1 FROM person
        WHERE id = ANY(%(ids)s::int[]) OR uuid = ANY(%(uuids)s::uuid[])
        ORDER BY id
        {strength}
        """,
        dict(ids=list(ids), uuids=list(uuids)),
    )
