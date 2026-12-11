from typing import Literal

from pydantic import BaseModel

from serviceshared.duoenv.api import KID_API_KEY, KID_API_URL
from serviceshared.httpxclient import make_http_client


class Claim(BaseModel):
    challengeId: str


class ChallengeStatus(BaseModel):
    status: Literal['PENDING', 'IN_PROGRESS', 'PASS', 'FAIL']
    sessionId: str | None = None


class AgeVerification(BaseModel):
    verifiedAge: int


class Session(BaseModel):
    ageVerification: AgeVerification | None = None


_HEADERS = {'Authorization': f'Bearer {KID_API_KEY}'}


async def claim(claim_token: str) -> Claim:
    async with make_http_client() as client:
        response = await client.post(
            f'{KID_API_URL}/client/claim',
            headers=_HEADERS,
            json=dict(claimToken=claim_token),
        )
    response.raise_for_status()
    return Claim.model_validate(response.json())


async def get_challenge_status(challenge_id: str) -> ChallengeStatus:
    async with make_http_client() as client:
        response = await client.get(
            f'{KID_API_URL}/challenge/get-status',
            headers=_HEADERS,
            params=dict(challengeId=challenge_id),
        )
    response.raise_for_status()
    return ChallengeStatus.model_validate(response.json())


async def get_session(session_id: str) -> Session:
    async with make_http_client() as client:
        response = await client.get(
            f'{KID_API_URL}/session/get',
            headers=_HEADERS,
            params=dict(sessionId=session_id),
        )
    response.raise_for_status()
    return Session.model_validate(response.json())
