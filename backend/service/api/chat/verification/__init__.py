from typing import Literal

from service.api.async_lru_cache import AsyncLruCache
from serviceshared.commonsql import (
    required_verification_level_sql,
    verification_requirements_met_sql,
)
from serviceshared.database import api_tx, row_int

MissingVerification = Literal['basics', 'photos', 'age']

_Q_MISSING_VERIFICATION = f"""
SELECT
    verification_level_id,
    {required_verification_level_sql('person')} AS required_verification_level_id
FROM
    person
WHERE
    id = %(person_id)s
AND
    NOT {verification_requirements_met_sql('person')}
"""


@AsyncLruCache(ttl=3)  # 3 seconds
async def missing_verification(person_id: int) -> MissingVerification | None:
    async with api_tx('read committed') as tx:
        await tx.execute(_Q_MISSING_VERIFICATION, dict(person_id=person_id))
        row = await tx.fetchone()

    if row is None:
        return None

    level = row_int(row, 'verification_level_id')
    required_level = row_int(row, 'required_verification_level_id')

    if level >= required_level:
        return 'age'

    return 'photos' if required_level == 3 else 'basics'
