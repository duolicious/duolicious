import httpx

import service.api.duotypes as t
from service.api.agecheck.sql import (
    Q_AGE_CHECK_JOB,
    Q_FINISH_AGE_CHECK,
    Q_SET_AGE_CHECK_ID,
)
from serviceshared.database import api_tx
from serviceshared.database.tx import Row
from serviceshared.kid import get_age_check_status, start_age_check
from serviceshared.util import Json
from serviceshared.verification.agerules import age_check_methods
from serviceshared.verification.messages import V_AGE, V_AGE_CHECK, V_FINISHING

PENDING: dict[str, Json] = dict(status='age-check', message=V_AGE_CHECK)


async def _age_check_job(person_id: int | None) -> Row | None:
    async with api_tx() as tx:
        cur = await tx.execute(Q_AGE_CHECK_JOB, dict(person_id=person_id))
        return await cur.fetchone()


async def _finish_age_check(
    verification_job_id: int,
    kid_verification_id: str,
) -> dict[str, Json]:
    result = await get_age_check_status(kid_verification_id)

    if result.status == 'PASS':
        status, message = 'queued', V_FINISHING
    elif result.status == 'FAIL':
        status, message = 'failure', V_AGE
    else:
        return PENDING

    async with api_tx() as tx:
        await tx.execute(Q_FINISH_AGE_CHECK, dict(
            verification_job_id=verification_job_id,
            status=status,
            message=message,
            age_checked=result.status == 'PASS',
        ))

    return dict(status=status, message=message)


async def post_age_check(
    s: t.SessionInfo,
    req: t.PostAgeCheck,
) -> Json | tuple[str, int]:
    job = await _age_check_job(s.person_id)

    if not job:
        return '', 404

    country_code = job['country_code']
    subdivision_code = job['subdivision_code']
    jurisdiction = subdivision_code or country_code

    if not jurisdiction:
        return '', 500

    if req.method not in age_check_methods(country_code, subdivision_code):
        return '', 400

    try:
        finished = (
            await _finish_age_check(job['id'], job['kid_verification_id'])
            if job['kid_verification_id']
            else PENDING
        )

        if finished != PENDING:
            return finished

        age_check = await start_age_check(jurisdiction, req.method)
    except (httpx.HTTPError, ValueError):
        return 'Age check request failed', 502

    async with api_tx() as tx:
        await tx.execute(Q_SET_AGE_CHECK_ID, dict(
            verification_job_id=job['id'],
            kid_verification_id=age_check.id,
        ))

    return dict(url=age_check.url)


async def post_age_check_finish(s: t.SessionInfo) -> Json | tuple[str, int]:
    job = await _age_check_job(s.person_id)

    if not job or not job['kid_verification_id']:
        return '', 404

    try:
        return await _finish_age_check(job['id'], job['kid_verification_id'])
    except (httpx.HTTPError, ValueError):
        return 'Age check request failed', 502
