import asyncio
import base64
import json
import secrets

import service.api.duotypes as t
from service.api.person.duophoto import CropSize
from service.api.person.images import put_image_in_object_store
from service.api.person.sql import (
    Q_AGE_CHECK_JOB,
    Q_DELETE_VERIFICATION_JOB,
    Q_FINISH_AGE_CHECK,
    Q_SET_AGE_CHECK_ID,
    Q_INSERT_VERIFICATION_JOB,
    Q_QUEUE_LIVENESS_VERIFICATION_JOB,
)
from service.api.redisclient import make_redis_client
from serviceshared.database import api_tx
from serviceshared.duoenv.api import LIVENESS_ROLE_ARN
from serviceshared.duoenv.shared import LIVENESS_REGION
from serviceshared.kid import get_age_check_status, start_age_check
from serviceshared.rekognition import rekognition, sts
from serviceshared.util import Json
from serviceshared.verification.agerules import age_rules
from serviceshared.verification.messages import (
    V_AGE,
    V_AGE_CHECK,
    V_FINISHING,
    V_NOT_LIVE,
    V_QUEUED,
)

_redis = make_redis_client()

_SESSION_SECONDS = 900

MIN_LIVENESS_CONFIDENCE = 90.0

_STREAMING_POLICY = json.dumps({
    'Version': '2012-10-17',
    'Statement': [{
        'Effect': 'Allow',
        'Action': 'rekognition:StartFaceLivenessSession',
        'Resource': '*',
    }],
})


def _owner_key(session_id: str) -> str:
    return f'liveness-session:{session_id}'


async def post_liveness_session(s: t.SessionInfo) -> Json:
    session = await asyncio.to_thread(rekognition.create_face_liveness_session)
    session_id = session['SessionId']

    role = await asyncio.to_thread(
        sts.assume_role,
        RoleArn=LIVENESS_ROLE_ARN,
        RoleSessionName=f'liveness-{s.person_id}',
        DurationSeconds=_SESSION_SECONDS,
        Policy=_STREAMING_POLICY,
    )

    await _redis.set(_owner_key(session_id), str(s.person_id), ex=_SESSION_SECONDS)

    credentials = role['Credentials']
    return dict(
        session_id=session_id,
        region=LIVENESS_REGION,
        credentials=dict(
            access_key_id=credentials['AccessKeyId'],
            secret_access_key=credentials['SecretAccessKey'],
            session_token=credentials['SessionToken'],
            expiration=credentials['Expiration'].isoformat(),
        ),
    )


async def post_liveness_verify(
    s: t.SessionInfo,
    session_id: str,
) -> Json | tuple[str, int]:
    if await _redis.getdel(_owner_key(session_id)) != str(s.person_id):
        return '', 404

    result = await asyncio.to_thread(
        rekognition.get_face_liveness_session_results,
        SessionId=session_id,
    )

    confidence = float(result.get('Confidence', 0.0))

    if result['Status'] != 'SUCCEEDED' or confidence < MIN_LIVENESS_CONFIDENCE:
        return dict(status='failure', message=V_NOT_LIVE)

    selfie = t.Base64File.model_validate(dict(
        position=1,
        base64=base64.b64encode(result['ReferenceImage']['Bytes']).decode(),
        top=0,
        left=0,
    ))

    width, height = selfie.image.size
    side = min(width, height)
    crop_size = CropSize(top=(height - side) // 2, left=(width - side) // 2)

    photo_uuid = secrets.token_hex(32)

    params = dict(
        person_id=s.person_id,
        photo_uuid=photo_uuid,
        liveness_confidence=confidence,
        message=V_QUEUED,
    )

    async with api_tx() as tx:
        await tx.execute(Q_DELETE_VERIFICATION_JOB, params)
        await tx.execute(Q_INSERT_VERIFICATION_JOB, params)

    await put_image_in_object_store(
        photo_uuid, selfie, crop_size, sizes=[450])

    async with api_tx() as tx:
        await tx.execute(Q_QUEUE_LIVENESS_VERIFICATION_JOB, params)

    return dict(status='queued', message=V_QUEUED)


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
