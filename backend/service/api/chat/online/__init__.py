from uuid import UUID
import logging
import redis.asyncio as redis
from service.api.answerspush import answers_channel
from service.api.chat.chatutil import (
    fetch_hides_online_status,
    fetch_id_from_username,
    redis_has_subscribers,
)
from enum import Enum
from serviceshared.commonsql import Q_UPDATE_LAST
from serviceshared.batcher import Batcher
from service.api.chat.session import Session
from service.api.chatprotocol.outbound import (
    OnlineEvent,
    Outbound,
    SubscribeBad,
    SubscribeOk,
    UnsubscribeBad,
    UnsubscribeOk,
    to_bus,
)
from serviceshared.database import api_tx, lock_people
import asyncio
import time
from collections.abc import Sequence
from functools import lru_cache
from pathlib import Path
from dataclasses import dataclass
from serviceshared.constants import (
    LAST_UPDATE_INTERVAL_SECONDS,
    MAX_ONLINE_SUBSCRIPTIONS,
    ONLINE_PRESENCE_TTL_SECONDS,
)

logger = logging.getLogger(__name__)

_TEST_INPUT_DIR = Path(__file__).parents[4] / 'test' / 'input'


def _read_test_input(name: str) -> str | None:
    try:
        return (_TEST_INPUT_DIR / name).read_text().strip()
    except:
        return None


@lru_cache(maxsize=1)
def _max_online_subscriptions(ttl_hash: int) -> int:
    if _read_test_input('enable-mocking') != '1':
        return MAX_ONLINE_SUBSCRIPTIONS

    override = _read_test_input('max-online-subscriptions')

    try:
        return MAX_ONLINE_SUBSCRIPTIONS if override is None else int(override)
    except ValueError:
        return MAX_ONLINE_SUBSCRIPTIONS


def max_online_subscriptions() -> int:
    return _max_online_subscriptions(ttl_hash=round(time.time()))

FMT_KEY = 'online-{username}'


class OnlineStatus(Enum):
    ONLINE = 'online'
    ONLINE_RECENTLY = 'online-recently'
    OFFLINE = 'offline'


Q_UPDATE_SESSION_LAST_ONLINE = """
UPDATE
    duo_session
SET
    last_online_time = NOW()
WHERE
    session_token_hash = %(session_token_hash)s
"""


Q_UPDATE_CAME_ONLINE = """
UPDATE
    person
SET
    came_online_time = NOW(),
    unseen_notification_count = 0
WHERE
    uuid = %(person_uuid)s
"""


Q_FETCH_SUBSCRIBABLE = """
SELECT
    uuid::TEXT AS username
FROM
    person
WHERE
    uuid IN (SELECT uuid_or_null(unnest(%(to_usernames)s::TEXT[])))
AND
    show_my_online_status
AND
    (public_profile OR %(from_id)s::INT IS NOT NULL)
AND NOT EXISTS (
    SELECT
        1
    FROM
        skipped
    WHERE
        subject_person_id = %(from_id)s AND object_person_id = person.id
    OR
        subject_person_id = person.id   AND object_person_id = %(from_id)s
)
"""


@dataclass(frozen=True)
class UpdateLastJob:
    session_username: str
    session_token_hash: str
    do_update_last_event: bool


def _seconds_since(last_seen: str | bytes) -> int | None:
    # Values written before presence was stored as a sighting time don't parse
    # as one; they report no age rather than a wrong one, until they expire.
    try:
        return max(0, int(time.time() - float(last_seen)))
    except ValueError:
        return None


def _channels(usernames: Sequence[str]) -> list[str]:
    return [
        channel
        for username in usernames
        for channel in (
            FMT_KEY.format(username=username),
            answers_channel(username))
    ]


def _online_event(
    username: str,
    last_seen: str | bytes | None,
    is_connected: bool,
) -> OnlineEvent:
    if last_seen is None:
        return OnlineEvent(username=username, status=OnlineStatus.OFFLINE.value)

    # A stored sighting can't say whether the user is connected *right now*: a
    # crashed worker never records the disconnection (the key just expires,
    # ONLINE_PRESENCE_TTL_SECONDS later). Whether any of the user's websocket
    # connections is subscribed to their username channel is authoritative --
    # it's the same subscription message delivery uses, and Redis drops it
    # when a connection dies -- so it decides between 'online' and
    # 'online-recently'. The stored value then only says when the user was last
    # seen. Pushed OnlineEvents need no such correction: connection lifecycle
    # emits them, and the disconnect path performs this same subscriber check
    # so a multi-device user stays 'online' until their last connection drops.
    if is_connected:
        return OnlineEvent(username=username, status=OnlineStatus.ONLINE.value)

    return OnlineEvent(
        username=username,
        status=OnlineStatus.ONLINE_RECENTLY.value,
        seconds_ago=_seconds_since(last_seen))


async def _redis_publish_status(
    redis_client: redis.Redis,
    username: str,
    status: OnlineStatus,
) -> None:
    key = FMT_KEY.format(username=username)

    # Only 'online-recently' describes a past sighting to whoever receives it,
    # and it is being published as the sighting happens, so its age is zero.
    pushed = OnlineEvent(
        username=username,
        status=status.value,
        seconds_ago=0 if status is OnlineStatus.ONLINE_RECENTLY else None)

    async with redis_client.pipeline(transaction=True) as pipe:
        pipe.publish(key, to_bus(pushed))
        pipe.set(key, str(time.time()), ex=ONLINE_PRESENCE_TTL_SECONDS)
        await pipe.execute()


def _presence_status(hidden: bool, online: bool) -> OnlineStatus:
    if hidden:
        return OnlineStatus.OFFLINE
    if online:
        return OnlineStatus.ONLINE
    return OnlineStatus.ONLINE_RECENTLY


async def redis_publish_online(
    redis_client: redis.Redis,
    username: str,
    *,
    online: bool | None = None,
    visible: bool | None = None,
) -> None:
    if visible is None:
        to_id = await fetch_id_from_username(username)
        hidden = to_id is not None and await fetch_hides_online_status(to_id)
    else:
        hidden = not visible

    if online is None:
        online = await redis_has_subscribers(redis_client, username)

    await _redis_publish_status(
        redis_client, username, _presence_status(hidden=hidden, online=online))

async def _fetch_subscribable(
    from_username: str | None,
    to_usernames: Sequence[str],
) -> set[str]:
    params = dict(
        from_id=from_username and await fetch_id_from_username(from_username),
        to_usernames=list(to_usernames),
    )

    async with api_tx('read committed') as tx:
        await tx.execute(Q_FETCH_SUBSCRIBABLE, params)
        rows = await tx.fetchall()

    return {row['username'] for row in rows}


async def _redis_subscribe_online(
    redis_client: redis.Redis,
    pubsub: redis.client.PubSub,
    session: Session,
    usernames: Sequence[str],
) -> list[OnlineEvent]:
    if not usernames:
        return []

    last_seen = await redis_client.mget(
        [FMT_KEY.format(username=username) for username in usernames])

    await pubsub.subscribe(*_channels(usernames))

    session.online_subscriptions.update(dict.fromkeys(usernames))
    excess = len(session.online_subscriptions) - max_online_subscriptions()

    if excess > 0:
        await _redis_unsubscribe_online(
            pubsub=pubsub,
            session=session,
            usernames=list(session.online_subscriptions)[:excess])

    subscribers = await redis_client.pubsub_numsub(*usernames)

    return [
        _online_event(username, seen, is_connected=count > 0)
        for username, seen, (_, count) in zip(usernames, last_seen, subscribers)
    ]


async def _redis_unsubscribe_online(
    pubsub: redis.client.PubSub,
    session: Session,
    usernames: Sequence[str],
) -> None:
    for username in usernames:
        session.online_subscriptions.pop(username, None)

    await pubsub.unsubscribe(*_channels(usernames))


async def maybe_redis_subscribe_online(
    from_username: str | None,
    to_usernames: Sequence[str],
    redis_client: redis.Redis,
    pubsub: redis.client.PubSub,
    session: Session,
) -> list[Outbound]:
    try:
        subscribable = await _fetch_subscribable(from_username, to_usernames)

        events = await _redis_subscribe_online(
            redis_client=redis_client,
            pubsub=pubsub,
            session=session,
            usernames=[u for u in to_usernames if u in subscribable])

        return [
            *(SubscribeBad(username=u) for u in to_usernames if u not in subscribable),
            *(SubscribeOk(username=event.username) for event in events),
            *events,
        ]
    except:
        logger.exception('Subscribing failed')
        return [SubscribeBad(username=username) for username in to_usernames]


async def maybe_redis_unsubscribe_online(
    usernames: Sequence[str],
    pubsub: redis.client.PubSub,
    session: Session,
) -> list[Outbound]:
    try:
        await _redis_unsubscribe_online(
            pubsub=pubsub,
            session=session,
            usernames=usernames)

        return [UnsubscribeOk(username=username) for username in usernames]
    except:
        logger.exception('Unsubscribing failed')
        return [UnsubscribeBad(username=username) for username in usernames]



async def process_batch(jobs: list[UpdateLastJob]) -> None:
    update_last_params_seq = [
        dict(person_uuid=job.session_username)
        for job in jobs
    ]

    session_params_seq = [
        dict(session_token_hash=job.session_token_hash)
        for job in jobs
    ]

    async with api_tx('read committed') as tx:
        await lock_people(tx, uuids=[UUID(job.session_username) for job in jobs])
        await tx.executemany(Q_UPDATE_LAST, update_last_params_seq)
        await tx.executemany(Q_UPDATE_SESSION_LAST_ONLINE, session_params_seq)


def update_last_once(
    session_username: str,
    session_token_hash: str,
    do_update_last_event: bool,
) -> None:
    _batcher.enqueue(
        UpdateLastJob(
            session_username=session_username,
            session_token_hash=session_token_hash,
            do_update_last_event=do_update_last_event,
        )
    )


async def update_online_once(
    redis_client: redis.Redis,
    session: Session,
    online: bool,
    do_update_last_event: bool = False,
) -> None:
    if session.username is None or session.session_token_hash is None:
        return

    update_last_once(
        session_username=session.username,
        session_token_hash=session.session_token_hash,
        do_update_last_event=do_update_last_event,
    )

    await redis_publish_online(
        redis_client=redis_client,
        username=session.username,
        online=online,
    )


async def update_came_online_if_first_client(
    redis_client: redis.Redis,
    session: Session,
) -> None:
    """
    Stamp `person.came_online_time` and zero the unseen-notification count (the
    app-icon badge) if this session's user is going from zero connected clients
    to one. Zeroing only on that transition is enough in practice: the count
    only increments while the user has no connected clients, so it stays zero
    while another client is connected — except when a notification's
    subscriber check races a connecting client and the increment lands just
    after the zeroing. Such a leftover survives until the next zero-to-one
    transition, which the badge's best-effort precision tolerates; don't build
    on the count being exactly zero while a client is connected. Must run when
    a connection authenticates, before the connection subscribes to its own
    username channel, since that subscription is what counts as a connected
    client.
    """
    if session.username is None:
        return

    if await redis_has_subscribers(redis_client, session.username):
        return

    async with api_tx('read committed') as tx:
        await tx.execute(
            Q_UPDATE_CAME_ONLINE,
            dict(person_uuid=session.username))


async def update_online_forever(
    redis_client: redis.Redis,
    session: Session,
) -> None:
    try:
        await update_online_once(
            redis_client=redis_client,
            session=session,
            online=True,
            do_update_last_event=True,
        )

        while True:
            await asyncio.sleep(LAST_UPDATE_INTERVAL_SECONDS)

            await update_online_once(
                redis_client=redis_client,
                session=session,
                online=True,
            )
    except asyncio.exceptions.CancelledError:
        pass
    except:
        logger.exception('Online-status loop failed')
        raise


_batcher = Batcher[UpdateLastJob](
    process_fn=process_batch,
    flush_interval=1.0,
    max_batch_size=1000,
)
