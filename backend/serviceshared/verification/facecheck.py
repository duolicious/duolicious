import asyncio
import json
import logging
from dataclasses import dataclass
from typing import Literal

from openai.types.chat import ChatCompletionMessageParam

from serviceshared.rekognition import rekognition
from serviceshared.util import Json
from serviceshared.verification import (
    ETHNICITY_TRUTHINESS_THRESHOLD,
    PROMPT_PREAMBLE,
    VerificationResult,
    _mock_response_file,
    completion,
    ethnicity_lines,
    failure,
    get_image_bytes,
    get_user_content,
    success,
)
from serviceshared.verification.messages import (
    V_AGE,
    V_ETHNCITY,
    V_GENDER,
    V_MANY_PEOPLE,
    V_NO_PEOPLE,
    V_SOMETHING_WENT_WRONG,
)

logger = logging.getLogger(__name__)

PHOTO_SIMILARITY_THRESHOLD = 90.0
AGE_RANGE_MARGIN = 0.25
DETECTED_GENDERS = {'Man': 'Male', 'Woman': 'Female'}


@dataclass(frozen=True)
class AgeCheckNeeded:
    raw_json: str


def is_verified_gender(claimed_gender: str, detected_gender: str) -> bool:
    expected = DETECTED_GENDERS.get(claimed_gender)
    return expected is None or expected == detected_gender


def is_verified_age(claimed_age: int, low: int, high: int) -> bool:
    return (
        low * (1 - AGE_RANGE_MARGIN)
        <= claimed_age
        <= high * (1 + AGE_RANGE_MARGIN)
    )


def age_decision(
    low: int,
    high: int,
    age_verified: bool,
    age_verification_required: bool,
    challenge_age: int,
) -> Literal['adult', 'age-check']:
    if age_verified:
        return 'adult'

    if age_verification_required or (low + high) / 2 < challenge_age:
        return 'age-check'

    return 'adult'


async def _similarity(proof: bytes, uuid: str) -> float:
    try:
        response = await asyncio.to_thread(
            rekognition.compare_faces,
            SourceImage={'Bytes': proof},
            TargetImage={'Bytes': await get_image_bytes(uuid)},
            SimilarityThreshold=0,
        )
    except rekognition.exceptions.InvalidParameterException:
        return 0.0

    return max(
        (float(match['Similarity']) for match in response['FaceMatches']),
        default=0.0,
    )


def _messages_content(claimed_ethnicity: str) -> str:
    return '\n'.join([
        PROMPT_PREAMBLE,
        '',
        '```typescript',
        '{',
        *ethnicity_lines(claimed_ethnicity),
        '}',
        '```',
    ])


async def _ethnicity_response(
    proof_uuid: str,
    claimed_ethnicity: str,
) -> str | None:
    if _mock_response_file and _mock_response_file.exists():
        return _mock_response_file.read_text()

    messages: list[ChatCompletionMessageParam] = [
        {
            'role': 'system',
            'content': _messages_content(claimed_ethnicity),
        },
        {
            'role': 'user',
            'content': await get_user_content(proof_uuid, []),
        },
    ]

    return await completion(messages)


async def _verify_face_check(
    audit: dict[str, Json],
    proof_uuid: str,
    claimed_uuids: list[str],
    claimed_age: int,
    claimed_gender: str,
    claimed_ethnicity: str | None,
    age_verified: bool,
    age_verification_required: bool,
    challenge_age: int,
) -> VerificationResult | AgeCheckNeeded:
    proof = await get_image_bytes(proof_uuid)

    faces = (await asyncio.to_thread(
        rekognition.detect_faces,
        Image={'Bytes': proof},
        Attributes=['AGE_RANGE', 'GENDER'],
    ))['FaceDetails']

    if not faces:
        return failure(V_NO_PEOPLE, json.dumps(audit))

    if len(faces) > 1:
        return failure(V_MANY_PEOPLE, json.dumps(audit))

    low = int(faces[0]['AgeRange']['Low'])
    high = int(faces[0]['AgeRange']['High'])
    audit['age_range'] = [low, high]

    if not is_verified_age(claimed_age, low, high):
        return failure(V_AGE, json.dumps(audit))

    detected_gender = str(faces[0]['Gender']['Value'])
    audit['gender'] = detected_gender

    if not is_verified_gender(claimed_gender, detected_gender):
        return failure(V_GENDER, json.dumps(audit))

    decision = age_decision(
        low, high, age_verified, age_verification_required, challenge_age)

    if decision == 'age-check':
        return AgeCheckNeeded(raw_json=json.dumps(audit))

    similarities = [await _similarity(proof, uuid) for uuid in claimed_uuids]
    audit['photo_similarity'] = dict(zip(claimed_uuids, similarities))

    if claimed_ethnicity:
        response = await _ethnicity_response(proof_uuid, claimed_ethnicity)
        audit['ai_response'] = response

        if not response:
            return failure(V_SOMETHING_WENT_WRONG, json.dumps(audit))

        ethnicity = float(json.loads(response)['image_1_has_claimed_ethnicity'])

        if ethnicity < ETHNICITY_TRUTHINESS_THRESHOLD:
            return failure(V_ETHNCITY, json.dumps(audit))

    return success(
        verified_uuids=[
            uuid
            for uuid, similarity in zip(claimed_uuids, similarities)
            if similarity >= PHOTO_SIMILARITY_THRESHOLD
        ],
        is_verified_age=True,
        is_verified_gender=True,
        is_verified_ethnicity=bool(claimed_ethnicity),
        raw_json=json.dumps(audit),
    )


async def verify_face_check(
    proof_uuid: str,
    claimed_uuids: list[str],
    claimed_age: int,
    claimed_gender: str,
    claimed_ethnicity: str | None,
    liveness_confidence: float,
    age_verified: bool,
    age_verification_required: bool,
    challenge_age: int,
) -> VerificationResult | AgeCheckNeeded:
    audit: dict[str, Json] = dict(
        liveness_confidence=liveness_confidence,
        age_verified=age_verified,
        age_verification_required=age_verification_required,
        challenge_age=challenge_age,
    )

    try:
        return await _verify_face_check(
            audit,
            proof_uuid=proof_uuid,
            claimed_uuids=claimed_uuids,
            claimed_age=claimed_age,
            claimed_gender=claimed_gender,
            claimed_ethnicity=claimed_ethnicity,
            age_verified=age_verified,
            age_verification_required=age_verification_required,
            challenge_age=challenge_age,
        )
    except Exception:
        logger.exception('Live verification failed')
        return failure(V_SOMETHING_WENT_WRONG, json.dumps(audit))
