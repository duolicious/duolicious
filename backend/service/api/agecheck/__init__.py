import service.api.duotypes as t
from service.api.agecheck.sql import (
    Q_AGE_CHECK_JOB,
    Q_FINISH_AGE_CHECK,
    Q_SET_AGE_CHECK_ID,
)
from serviceshared.database import api_tx
from serviceshared.kid import get_age_check_status, start_age_check
from serviceshared.util import Json
from serviceshared.verification.agerules import age_rules
from serviceshared.verification.messages import V_AGE, V_AGE_CHECK, V_FINISHING


async def post_age_check(
    s: t.SessionInfo,
    req: t.PostAgeCheck,
) -> Json | tuple[str, int]:
    async with api_tx() as tx:
        cur = await tx.execute(Q_AGE_CHECK_JOB, dict(person_id=s.person_id))
        job = await cur.fetchone()

    if not job:
        return '', 404

    country_code = job['country_code']
    subdivision_code = job['subdivision_code']
    jurisdiction = subdivision_code or country_code

    if not jurisdiction:
        return '', 500

    rules = age_rules(country_code, subdivision_code)
    if req.method not in rules.age_check_methods:
        return '', 400

    age_check = await start_age_check(jurisdiction, req.method)

    async with api_tx() as tx:
        await tx.execute(Q_SET_AGE_CHECK_ID, dict(
            verification_job_id=job['id'],
            kid_verification_id=age_check.id,
        ))

    return dict(url=age_check.url)


async def post_age_check_finish(s: t.SessionInfo) -> Json | tuple[str, int]:
    async with api_tx() as tx:
        cur = await tx.execute(Q_AGE_CHECK_JOB, dict(person_id=s.person_id))
        job = await cur.fetchone()

    if not job or not job['kid_verification_id']:
        return '', 404

    result = await get_age_check_status(job['kid_verification_id'])

    if result.status == 'PASS':
        status, message = 'queued', V_FINISHING
    elif result.status == 'FAIL':
        status, message = 'failure', V_AGE
    else:
        return dict(status='age-check', message=V_AGE_CHECK)

    async with api_tx() as tx:
        await tx.execute(Q_FINISH_AGE_CHECK, dict(
            verification_job_id=job['id'],
            status=status,
            message=message,
            age_checked=result.status == 'PASS',
        ))

    return dict(status=status, message=message)
