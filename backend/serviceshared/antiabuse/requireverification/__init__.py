from typing import Literal

from serviceshared.antiabuse.sql import ReportSource, Violation
from serviceshared.database import Tx

AutomodVerificationLevel = Literal['Basics only', 'Photos']

_NOT_MARKED_SAFE = """
NOT EXISTS (
    SELECT
        1
    FROM
        marked_safe
    WHERE
        marked_safe.person_id = person.id
    AND
        marked_safe.source = %(source)s
    AND
        marked_safe.violation = %(violation)s
)
"""

Q_REQUIRE_VERIFICATION_LEVEL = f"""
UPDATE
    person
SET
    automod_required_verification_level_id = GREATEST(
        automod_required_verification_level_id,
        (SELECT id FROM verification_level WHERE name = %(level)s)
    )
WHERE
    id = %(person_id)s
AND
    {_NOT_MARKED_SAFE}
"""

Q_REQUIRE_AGE_VERIFICATION = f"""
UPDATE
    person
SET
    age_verification_required_at = CASE
        WHEN age_verified_at IS NULL
        THEN COALESCE(age_verification_required_at, now())
    END,
    automod_required_verification_level_id = CASE
        WHEN verification_level_id = 1
        THEN GREATEST(automod_required_verification_level_id, 2)
        ELSE automod_required_verification_level_id
    END
WHERE
    id = %(person_id)s
AND (
        age_verified_at IS NULL
    OR
        verification_level_id = 1
)
AND
    {_NOT_MARKED_SAFE}
"""


async def require_verification_level(
    tx: Tx,
    person_id: int,
    level: AutomodVerificationLevel,
    source: ReportSource,
    violation: Violation,
) -> bool:
    cur = await tx.execute(Q_REQUIRE_VERIFICATION_LEVEL, dict(
        person_id=person_id,
        level=level,
        source=source,
        violation=violation,
    ))

    return cur.rowcount > 0


async def require_age_verification(
    tx: Tx,
    person_id: int,
    source: ReportSource,
) -> bool:
    cur = await tx.execute(Q_REQUIRE_AGE_VERIFICATION, dict(
        person_id=person_id,
        source=source,
        violation='underage',
    ))

    return cur.rowcount > 0
