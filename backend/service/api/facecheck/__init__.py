import asyncio
import io
import json
import secrets

from botocore.exceptions import BotoCoreError, ClientError
from PIL import Image
from starlette.concurrency import run_in_threadpool

import service.api.duotypes as t
import service.api.responsetypes as r
from service.api.facecheck.sql import Q_QUEUE_FACE_CHECK_JOB
from service.api.person.images import bucket, process_image_as_jpeg
from service.api.person.sql import (
    Q_DELETE_VERIFICATION_JOB,
    Q_INSERT_VERIFICATION_JOB,
)
from service.api.redisclient import make_redis_client
from serviceshared import asyncboto
from serviceshared.database import api_tx, person_tx
from serviceshared.duoenv.api import LIVENESS_ROLE_ARN
from serviceshared.duoenv.shared import LIVENESS_REGION
from serviceshared.rekognition import rekognition, sts
from serviceshared.verification.messages import V_NOT_LIVE, V_QUEUED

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


async def post_liveness_session(
    s: t.SessionInfo,
) -> r.LivenessSession | tuple[str, int]:
    try:
        session = await asyncio.to_thread(
            rekognition.create_face_liveness_session)
        role = await asyncio.to_thread(
            sts.assume_role,
            RoleArn=LIVENESS_ROLE_ARN,
            RoleSessionName=f'liveness-{s.person_id}',
            DurationSeconds=_SESSION_SECONDS,
            Policy=_STREAMING_POLICY,
        )
    except (BotoCoreError, ClientError):
        return 'Face check request failed', 502

    session_id = session['SessionId']

    await _redis.set(_owner_key(session_id), str(s.person_id), ex=_SESSION_SECONDS)

    credentials = role['Credentials']
    return r.LivenessSession(
        session_id=session_id,
        region=LIVENESS_REGION,
        credentials=r.LivenessCredentials(
            access_key_id=credentials['AccessKeyId'],
            secret_access_key=credentials['SecretAccessKey'],
            session_token=credentials['SessionToken'],
            expiration=credentials['Expiration'].isoformat(),
        ),
    )


async def post_liveness_verify(
    s: t.SessionInfo,
    session_id: str,
) -> r.VerificationProgress | tuple[str, int]:
    if await _redis.get(_owner_key(session_id)) != str(s.person_id):
        return '', 404

    try:
        result = await asyncio.to_thread(
            rekognition.get_face_liveness_session_results,
            SessionId=session_id,
        )
    except (BotoCoreError, ClientError):
        return 'Face check request failed', 502

    if not await _redis.delete(_owner_key(session_id)):
        return '', 404

    confidence = float(result.get('Confidence', 0.0))

    if result['Status'] != 'SUCCEEDED' or confidence < MIN_LIVENESS_CONFIDENCE:
        return r.VerificationProgress(status='failure', message=V_NOT_LIVE)

    selfie = Image.open(io.BytesIO(result['ReferenceImage']['Bytes']))

    photo_uuid = secrets.token_hex(32)

    params = dict(
        person_id=s.person_id,
        photo_uuid=photo_uuid,
        liveness_confidence=confidence,
        message=V_QUEUED,
    )

    async with person_tx(s.person_id) as tx:
        await tx.execute(Q_DELETE_VERIFICATION_JOB, params)
        await tx.execute(Q_INSERT_VERIFICATION_JOB, params)

    await asyncboto.put_object(
        bucket,
        Key=f'450-{photo_uuid}.jpg',
        Body=await run_in_threadpool(process_image_as_jpeg, selfie, 450),
    )

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_QUEUE_FACE_CHECK_JOB, params)

    return r.VerificationProgress(status='queued', message=V_QUEUED)
