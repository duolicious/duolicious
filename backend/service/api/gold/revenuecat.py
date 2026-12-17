import hmac
import logging
from datetime import datetime, timezone
from urllib.parse import quote
from uuid import UUID

import httpx
from pydantic import BaseModel

import service.api.duotypes as t
from serviceshared.database import api_tx, row_int
from serviceshared.duoenv.api import (
    REVENUECAT_API_KEY,
    REVENUECAT_API_URL,
    REVENUECAT_PROJECT_ID,
    REVENUECAT_WEBHOOK_TOKEN,
)
from serviceshared.gold import sync_gold
from serviceshared.gold.sql import Q_GRANT_GOLD, Q_REVOKE_GOLD
from serviceshared.httpxclient import make_http_client
from service.api.auth.bearer import bearer_token
from service.api.duohash import sha512
from service.api.gold.sql import (
    Q_INSERT_REF_PAYMENT,
    Q_SELECT_REVENUECAT_AUTHORIZED,
)
from starlette.requests import Request

logger = logging.getLogger(__name__)

class _Subscription(BaseModel):
    gives_access: bool


class _Subscriptions(BaseModel):
    items: list[_Subscription]


def _is_uuid(s: str) -> bool:
    try:
        UUID(s)
        return True
    except ValueError:
        return False


def _lagging(
    event: t.RevenuecatEvent | None,
    has_gold: dict[str, bool | None],
) -> bool:
    match event:
        case t.TransferEvent(
                transferred_from=transferred_from,
                transferred_to=transferred_to):
            return (
                any(has_gold[uuid] for uuid in transferred_from) and
                not any(has_gold[uuid] for uuid in transferred_to))
        case _:
            return False


async def _has_gold(app_user_id: str) -> bool | None:
    path = (
        f'/v2/projects/{quote(REVENUECAT_PROJECT_ID, safe="")}'
        f'/customers/{quote(app_user_id, safe="")}/subscriptions')
    try:
        async with make_http_client() as client:
            response = await client.get(
                f'{REVENUECAT_API_URL}{path}',
                params=dict(limit=100),
                headers=dict(Authorization=f'Bearer {REVENUECAT_API_KEY}'),
            )
        subscriptions = _Subscriptions.model_validate(
            response.raise_for_status().json())
        return any(s.gives_access for s in subscriptions.items)
    except (httpx.HTTPError, ValueError) as e:
        logger.warning(f'RevenueCat GET {path} failed: {e}')
        return None


async def _authorized(token: str) -> bool:
    if hmac.compare_digest(token.encode(), REVENUECAT_WEBHOOK_TOKEN.encode()):
        return True

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(
            Q_SELECT_REVENUECAT_AUTHORIZED,
            dict(token_hash_revenuecat=sha512(token)),
        )
        return await tx.fetchone() is not None


async def _gold_by_uuid(
    event: t.RevenuecatEvent | None,
) -> dict[str, bool | None]:
    match event:
        case t.AppUserEvent(type=event_type, app_user_id=app_user_id):
            return {app_user_id: event_type != 'EXPIRATION'}
        case t.TransferEvent(
                transferred_from=transferred_from,
                transferred_to=transferred_to):
            return {
                uuid: _is_uuid(uuid) and await _has_gold(uuid)
                for uuid in dict.fromkeys(transferred_from + transferred_to)
            }
        case _:
            return {}


async def post_revenuecat(
    req: t.PostRevenuecat,
    request: Request,
) -> tuple[str, int] | dict[str, list[str]]:
    if not await _authorized(bearer_token(request)):
        return 'Unauthorized', 401

    has_gold = await _gold_by_uuid(req.event)
    if not has_gold:
        return 'Payload ignored because of its format', 200

    if None in has_gold.values():
        return 'RevenueCat request failed', 502

    if _lagging(req.event, has_gold):
        return 'RevenueCat does not show this event yet', 503

    async with api_tx('READ COMMITTED') as tx:
        updated: dict[str, int] = {}
        for uuid in has_gold:
            await tx.execute(
                Q_GRANT_GOLD if has_gold[uuid] else Q_REVOKE_GOLD,
                dict(
                    provider='revenuecat',
                    provider_subscription_id=uuid,
                    person_uuid=uuid,
                    expires_at='infinity',
                ),
            )
            row = await tx.fetchone()
            if row is not None:
                updated[uuid] = row_int(row, 'person_id')

        await sync_gold(tx, updated.values())

        if req.payment is not None:
            await tx.execute(Q_INSERT_REF_PAYMENT, dict(
                provider='revenuecat',
                provider_payment_id=req.payment.transaction_id,
                provider_subscription_id=req.payment.original_transaction_id,
                person_uuid=req.payment.app_user_id,
                plan=req.payment.product_id,
                amount=req.payment.price_in_purchased_currency,
                currency=req.payment.currency,
                paid_at=datetime.fromtimestamp(
                    req.payment.purchased_at_ms / 1000, timezone.utc
                ).replace(tzinfo=None),
            ))

    return dict(
        all_uuids=sorted(has_gold),
        updated_uuids=sorted(updated),
        ignored_uuids=sorted(has_gold.keys() - updated.keys()),
    )
