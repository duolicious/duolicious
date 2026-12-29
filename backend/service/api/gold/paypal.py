import logging
from collections.abc import Iterable

from starlette.requests import Request
from starlette.responses import RedirectResponse

import service.api.duotypes as t
import service.api.responsetypes as r
from serviceshared import paypal
from serviceshared.database import Tx, api_tx, row_bool, row_str
from serviceshared.gold.sql import Q_GRANT_GOLD
from serviceshared.util import Json, parse_uuid
from serviceshared.util.coerce import integer, string
from service.api.auth.oauth_redirect import redirect
from service.api.search.rediscache import redis_cache
from service.api.gold.sql import (
    Q_HAS_LIVE_SUBSCRIPTION,
    Q_INSERT_REF_PAYMENT,
    Q_LIVE_PAYPAL_SUBSCRIPTION_IDS,
)
from serviceshared.duoenv.api import (
    PAYPAL_APEX_REDIRECT_URL,
    PAYPAL_RETURN_URL,
    PAYPAL_WEB_REDIRECT_URL,
)

logger = logging.getLogger(__name__)

@redis_cache(ttl=10)
async def _plan_dump(plan_id: str) -> dict[str, Json] | None:
    plan = await paypal.fetch_plan(plan_id)
    return None if plan is None else plan.model_dump()


async def _plan(plan_id: str) -> paypal.PaypalPlan | None:
    dump = await _plan_dump(plan_id)
    return None if dump is None else paypal.PaypalPlan.model_validate(dump)


@redis_cache(ttl=10)
async def _plans() -> list[dict[str, Json]] | None:
    plans = await paypal.fetch_plans()
    return None if plans is None else [plan.model_dump() for plan in plans]


async def get_plans() -> list[paypal.PaypalPlan] | tuple[str, int]:
    plans = await _plans()
    if plans is None:
        return 'PayPal request failed', 502
    return [paypal.PaypalPlan.model_validate(plan) for plan in plans]


async def live_subscription_ids(tx: Tx, person_ids: Iterable[int]) -> list[str]:
    cur = await tx.execute(
        Q_LIVE_PAYPAL_SUBSCRIPTION_IDS, dict(person_ids=list(person_ids)))
    return [row_str(r, 'provider_subscription_id') for r in await cur.fetchall()]


async def _apply(subscription: paypal.PaypalSubscription) -> bool:
    plan = await _plan(subscription.plan_id)
    if plan is None:
        raise RuntimeError('PayPal plan is unavailable')

    expires_at = paypal.paid_until(subscription, plan)
    if expires_at is None:
        return False

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_GRANT_GOLD, dict(
            provider='paypal',
            provider_subscription_id=subscription.id,
            person_uuid=parse_uuid(subscription.custom_id),
            expires_at=expires_at,
        ))
        if await tx.fetchone() is not None:
            return True

    if expires_at == 'infinity':
        logger.warning(
            f'Cancelling PayPal subscription {subscription.id}: '
            'nobody can hold it')
        await paypal.cancel_subscription(subscription.id)
    return False


async def post_subscribe(
    req: t.PostPaypalSubscribe,
    s: t.SessionInfo,
) -> r.PaypalApproval | tuple[str, int]:
    plans = await _plans()
    if plans is None:
        return 'PayPal request failed', 502
    if req.plan_id not in [plan['id'] for plan in plans]:
        return 'Unknown plan', 422

    async with api_tx() as tx:
        row = await tx.require_one(
            Q_HAS_LIVE_SUBSCRIPTION, dict(person_id=s.person_id))
    if row_bool(row, 'has_live_subscription'):
        return 'Already subscribed', 409

    approve_url = await paypal.create_subscription(
        req.plan_id,
        string(s.person_uuid),
        f'{PAYPAL_RETURN_URL}/{req.redirect_target}',
    )
    if approve_url is None:
        return 'PayPal request failed', 502

    return r.PaypalApproval(approve_url=approve_url)


async def get_return(
    target: str,
    subscription_id: str,
) -> RedirectResponse | tuple[str, int]:
    target_url = (
        PAYPAL_WEB_REDIRECT_URL if target == 'web' else PAYPAL_APEX_REDIRECT_URL)

    if not subscription_id:
        return redirect(target_url, paypal='cancelled')

    subscription = await paypal.fetch_subscription(subscription_id)
    if subscription and subscription.status == 'APPROVAL_PENDING':
        return redirect(target_url, paypal='cancelled')

    if subscription and await _apply(subscription):
        return redirect(target_url, paypal='subscribed')

    return redirect(target_url, paypal='pending')


async def post_cancel(s: t.SessionInfo) -> tuple[str, int] | None:
    async with api_tx() as tx:
        subscription_ids = await live_subscription_ids(tx, [integer(s.person_id)])

    if not subscription_ids:
        return 'No PayPal subscription to cancel', 404

    (subscription_id,) = subscription_ids
    if not await paypal.cancel_subscription(subscription_id):
        return 'PayPal request failed', 502

    subscription = await paypal.fetch_subscription(subscription_id)
    if subscription is not None:
        await _apply(subscription)

    return None


async def post_webhook(
    req: t.PostPaypalWebhook,
    request: Request,
) -> r.PaypalWebhookResult | tuple[str, int]:
    if not await paypal.verify_webhook(request.headers, await request.json()):
        return 'Unauthorized', 401

    sale = req.resource if isinstance(req.resource, paypal.PaypalSale) else None
    subscription = await paypal.fetch_subscription(
        req.resource.id if sale is None else sale.billing_agreement_id)
    if subscription is None:
        return 'PayPal request failed', 502

    if sale is not None:
        async with api_tx('READ COMMITTED') as tx:
            await tx.execute(Q_INSERT_REF_PAYMENT, dict(
                provider='paypal',
                provider_payment_id=sale.id,
                provider_subscription_id=subscription.id,
                person_uuid=parse_uuid(subscription.custom_id),
                plan=subscription.plan_id,
                amount=sale.amount.total,
                currency=sale.amount.currency,
                paid_at=sale.create_time,
            ))

    return r.PaypalWebhookResult(ignored=not await _apply(subscription))
