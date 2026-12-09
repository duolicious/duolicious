from typing import Literal

from pydantic import BaseModel

from serviceshared.duoenv.api import KID_API_KEY, KID_API_URL
from serviceshared.httpxclient import make_http_client
from serviceshared.verification.agerules import AgeCheckMethod


class AgeCheck(BaseModel):
    id: str
    url: str


class AgeCheckStatus(BaseModel):
    status: Literal['PENDING', 'IN_PROGRESS', 'PASS', 'FAIL']
    method: str | None = None
    failureReason: str | None = None


_HEADERS = {'Authorization': f'Bearer {KID_API_KEY}'}

_ENDPOINTS: dict[AgeCheckMethod, str] = {
    'id': 'perform-id-verification',
    'credit-card': 'perform-credit-card-verification',
}


async def start_age_check(
    jurisdiction: str,
    method: AgeCheckMethod,
) -> AgeCheck:
    async with make_http_client() as client:
        response = await client.post(
            f'{KID_API_URL}/age-verification/{_ENDPOINTS[method]}',
            headers=_HEADERS,
            json=dict(
                jurisdiction=jurisdiction,
                criteria=dict(ageCategory='ADULT'),
            ),
        )
    response.raise_for_status()
    return AgeCheck.model_validate(response.json())


async def get_age_check_status(verification_id: str) -> AgeCheckStatus:
    async with make_http_client() as client:
        response = await client.get(
            f'{KID_API_URL}/age-verification/get-status',
            headers=_HEADERS,
            params=dict(id=verification_id),
        )
    response.raise_for_status()
    return AgeCheckStatus.model_validate(response.json())
