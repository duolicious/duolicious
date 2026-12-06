from serviceshared.database import api_tx
from service.cron.verificationjobrunner.sql import *
from serviceshared.verification import verify
from serviceshared.verification.agerules import age_rules
from serviceshared.verification.facecheck import AgeCheckNeeded, verify_face_check
from serviceshared.verification.messages import (
    V_AGE_CHECK,
    V_CHECKING_SELFIE,
    V_FINISHING,
    V_SOMETHING_WENT_WRONG,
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
    age_checked: bool
    country_code: str | None
    subdivision_code: str | None

async def do_verification_job(verification_job: VerificationJob) -> None:
    async with api_tx() as tx:
        await tx.execute(
            Q_SET_VERIFICATION_JOB_RUNNING,
            dict(
                verification_job_id=verification_job.id,
                message=(
                    V_FINISHING
                    if verification_job.age_checked
                    else V_CHECKING_SELFIE
                ),
            )
        )

    verification_result = await (
        verify(
            proof_uuid=verification_job.proof_uuid,
            claimed_uuids=verification_job.claimed_uuids,
            claimed_age=verification_job.claimed_age,
            claimed_gender=verification_job.claimed_gender,
            claimed_ethnicity=verification_job.claimed_ethnicity,
        )
        if verification_job.liveness_confidence is None
        else verify_face_check(
            proof_uuid=verification_job.proof_uuid,
            claimed_uuids=verification_job.claimed_uuids,
            claimed_age=verification_job.claimed_age,
            claimed_gender=verification_job.claimed_gender,
            claimed_ethnicity=verification_job.claimed_ethnicity,
            liveness_confidence=verification_job.liveness_confidence,
            age_checked=verification_job.age_checked,
            challenge_age=age_rules(
                verification_job.country_code,
                verification_job.subdivision_code,
            ).challenge_age,
        )
    )

    if isinstance(verification_result, AgeCheckNeeded):
        params = dict(
            verification_job_id=verification_job.id,
            person_id=verification_job.person_id,
            verified_uuids=[],
            verified_age=False,
            verified_gender=False,
            verified_ethnicity=False,
            status='age-check',
            message=V_AGE_CHECK,
            verification_level_name='No verification',
            raw_json=verification_result.raw_json,
        )
    elif verification_result.success:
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

    async with api_tx() as tx:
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
            age_checked=row['age_checked'],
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
