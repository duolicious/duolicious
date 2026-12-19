from serviceshared.database import api_tx, person_tx
from service.cron.verificationjobrunner.sql import *
from serviceshared.verification import VerificationResult, failure, verify
from serviceshared.verification.agerules import age_rules
from serviceshared.verification.facecheck import AgeCheckNeeded, verify_face_check
from serviceshared.verification.messages import (
    V_AGE_CHECK,
    V_CHECKING_SELFIE,
    V_FINISHING,
    V_SOMETHING_WENT_WRONG,
    V_UPDATE_APP,
)
from service.cron.cronutil import log_stacktrace, MAX_RANDOM_START_DELAY
import asyncio
import random
from dataclasses import dataclass
import logging

from serviceshared.duoenv.cron import VERIFICATION_POLL_SECONDS

logger = logging.getLogger(__name__)

logger.info('Hello from cron module')

@dataclass
class VerificationJob:
    id: int
    person_id: int
    proof_uuid: str
    claimed_uuids: list[str]
    claimed_age: int
    claimed_gender: str
    claimed_ethnicity: str | None
    liveness_confidence: float | None
    resumed_after_age_check: bool
    age_verified: bool
    age_verification_required: bool
    country_code: str | None
    subdivision_code: str | None

async def _verify(
    verification_job: VerificationJob,
    challenge_age: int,
) -> VerificationResult | AgeCheckNeeded:
    if verification_job.liveness_confidence is not None:
        return await verify_face_check(
            proof_uuid=verification_job.proof_uuid,
            claimed_uuids=verification_job.claimed_uuids,
            claimed_age=verification_job.claimed_age,
            claimed_gender=verification_job.claimed_gender,
            claimed_ethnicity=verification_job.claimed_ethnicity,
            liveness_confidence=verification_job.liveness_confidence,
            age_verified=verification_job.age_verified,
            age_verification_required=verification_job.age_verification_required,
            challenge_age=challenge_age,
        )

    if (
        verification_job.age_verification_required and
        not verification_job.age_verified
    ):
        return failure(V_UPDATE_APP, '')

    return await verify(
        proof_uuid=verification_job.proof_uuid,
        claimed_uuids=verification_job.claimed_uuids,
        claimed_age=verification_job.claimed_age,
        claimed_gender=verification_job.claimed_gender,
        claimed_ethnicity=verification_job.claimed_ethnicity,
    )

async def do_verification_job(verification_job: VerificationJob) -> None:
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(
            Q_SET_VERIFICATION_JOB_RUNNING,
            dict(
                verification_job_id=verification_job.id,
                message=(
                    V_FINISHING
                    if verification_job.resumed_after_age_check
                    else V_CHECKING_SELFIE
                ),
            )
        )

    rules = age_rules(
        verification_job.country_code, verification_job.subdivision_code)

    verification_result = await _verify(verification_job, rules.challenge_age)

    if isinstance(verification_result, AgeCheckNeeded):
        async with api_tx('READ COMMITTED') as tx:
            await tx.execute(
                Q_SET_VERIFICATION_JOB_AGE_CHECK,
                dict(
                    verification_job_id=verification_job.id,
                    message=V_AGE_CHECK,
                    raw_json=verification_result.raw_json,
                )
            )
        return

    if verification_result.success:
        params = dict(
            verification_job_id=verification_job.id,
            person_id=verification_job.person_id,
            verified_uuids=verification_result.success.verified_uuids,
            verified_age=verification_result.success.is_verified_age,
            verified_gender=verification_result.success.is_verified_gender,
            verified_ethnicity=verification_result.success.is_verified_ethnicity,
            status='success',
            message='',
            verification_level_name=(
                'Photos'
                if verification_result.success.verified_uuids
                else 'Basics only'
            ),
            raw_json=verification_result.success.raw_json,
        )
    else:
        failure = verification_result.failure
        message = failure.reason if failure else V_SOMETHING_WENT_WRONG
        raw_json = failure.raw_json if failure else ''

        params = dict(
            verification_job_id=verification_job.id,
            person_id=verification_job.person_id,
            verified_uuids=[],
            verified_age=False,
            verified_gender=False,
            verified_ethnicity=False,
            status='failure',
            message=message,
            verification_level_name='No verification',
            raw_json=raw_json,
        )

    async with person_tx(verification_job.person_id) as tx:
        await tx.execute(Q_UPDATE_VERIFICATION_STATUS, params)

async def verify_once() -> None:
    async with api_tx() as tx:
        cur = await tx.execute(Q_QUEUED_VERIFICATION_JOBS)
        rows = await cur.fetchall()

    verification_jobs = [
        VerificationJob(
            id=row['id'],
            person_id=row['person_id'],
            proof_uuid=row['proof_uuid'],
            claimed_uuids=row['claimed_uuids'],
            claimed_age=row['claimed_age'],
            claimed_gender=row['claimed_gender'],
            claimed_ethnicity=row['claimed_ethnicity'],
            liveness_confidence=row['liveness_confidence'],
            resumed_after_age_check=row['resumed_after_age_check'],
            age_verified=row['age_verified'],
            age_verification_required=row['age_verification_required'],
            country_code=row['country_code'],
            subdivision_code=row['subdivision_code'],
        )
        for row in rows
    ]

    for verification_job in verification_jobs:
        await do_verification_job(verification_job)

async def verify_forever() -> None:
    await asyncio.sleep(random.randint(0, MAX_RANDOM_START_DELAY))
    while True:
        await log_stacktrace(verify_once)
        await asyncio.sleep(VERIFICATION_POLL_SECONDS)
