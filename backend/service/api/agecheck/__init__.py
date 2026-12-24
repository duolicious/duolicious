import httpx

import service.api.duotypes as t
from service.api.agecheck.sql import (
    Q_AGE_CHECK_JOB,
    Q_FINISH_AGE_CHECK,
    Q_SET_AGE_CHECK_ID,
)
from serviceshared.database import api_tx, person_tx
from serviceshared.database.tx import Row
from serviceshared.kid import claim, get_challenge_status, get_session
from serviceshared.util import Json
from serviceshared.verification.messages import V_AGE, V_AGE_CHECK, V_FINISHING

ADULT_AGE = 18


async def _age_check_job(person_id: int | None) -> Row | None:
    async with api_tx() as tx:
        cur = await tx.execute(Q_AGE_CHECK_JOB, dict(person_id=person_id))
        return await cur.fetchone()


async def _is_adult(session_id: str | None) -> bool:
    if not session_id:
        return False

    verification = (await get_session(session_id)).ageVerification

    return bool(verification and verification.verifiedAge >= ADULT_AGE)


async def _finish_age_check(
    person_id: int | None,
    verification_job_id: int,
    challenge_id: str,
) -> dict[str, Json] | None:
    challenge = await get_challenge_status(challenge_id)

    if challenge.status in ('PENDING', 'IN_PROGRESS'):
        return None

    passed = challenge.status == 'PASS' and await _is_adult(challenge.sessionId)
    status, message = ('queued', V_FINISHING) if passed else ('failure', V_AGE)

    async with person_tx(person_id) as tx:
        await tx.execute(Q_FINISH_AGE_CHECK, dict(
            person_id=person_id,
            verification_job_id=verification_job_id,
            status=status,
            message=message,
            passed=passed,
        ))

    return dict(status=status, message=message)


async def post_age_check(s: t.SessionInfo) -> Json | tuple[str, int]:
    job = await _age_check_job(s.person_id)

    if not job:
        return '', 404

    try:
        finished = job['kid_verification_id'] and await _finish_age_check(
            s.person_id, job['id'], job['kid_verification_id'])
    except (httpx.HTTPError, ValueError):
        return 'Age check request failed', 502

    return finished or dict(
        country_code=job['country_code'],
        subdivision_code=job['subdivision_code'],
        date_of_birth=job['date_of_birth'].isoformat(),
        email=job['email'],
        challenge_id=job['kid_verification_id'],
    )


async def post_age_check_claim(
    s: t.SessionInfo,
    req: t.PostAgeCheckClaim,
) -> tuple[str, int] | None:
    job = await _age_check_job(s.person_id)

    if not job:
        return '', 404

    try:
        challenge_id = (await claim(req.claim_token)).challengeId
    except (httpx.HTTPError, ValueError):
        return 'Age check request failed', 502

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_SET_AGE_CHECK_ID, dict(
            verification_job_id=job['id'],
            kid_verification_id=challenge_id,
        ))

    return None


async def post_age_check_finish(s: t.SessionInfo) -> Json | tuple[str, int]:
    job = await _age_check_job(s.person_id)

    if not job or not job['kid_verification_id']:
        return '', 404

    try:
        finished = await _finish_age_check(
            s.person_id, job['id'], job['kid_verification_id'])
    except (httpx.HTTPError, ValueError):
        return 'Age check request failed', 502

    return finished or dict(status='age-check', message=V_AGE_CHECK)
