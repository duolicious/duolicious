import dataclasses
from serviceshared.database import api_tx
import asyncio
from service.api import duohash
import logging
import regex
import sys
from websockets.exceptions import ConnectionClosedError
from service.api.async_lru_cache import AsyncLruCache
from service.api.auth.session import (
    SIGNED_OUT_CHANNEL_PREFIX,
    signed_out_channel,
)
import random
from datetime import datetime, timezone
from service.api.chat.robot9000 import Q_SELECT_INTRO_HASH, upsert_intro_hash
from service.api.chat.mayberegister import register_push_token
from service.api.chat.maybewebpush import register_web_push_subscription
from service.api.chat.notifications import (
    fetch_immediate_data,
    send_notifications,
    send_reaction_notifications,
)
from service.api.chat.hiddenwords import find_hidden_word
from service.api.chat.spam import is_spam_message
from service.api.chat.messagestorage.inbox import (
    fetch_inbox_flag,
    fetch_inbox_settings,
    get_inbox_entry,
    get_inbox_snapshot,
    mark_displayed,
)
from service.api.chat.messagestorage.chatmessage import (
    get_conversation,
    microseconds_to_chat_message_id,
    sibling_chat_message_id,
)
from service.api.chatprotocol.chat_message_id import encode_chat_message_id
from service.api.chat.messagestorage import (
    store_message,
    store_reaction,
)
from service.api.chat.messagestorage.reaction import fetch_reaction_target
from service.api.notificationdue import enqueue_notification_due
from service.api.chat.session import (
    Session,
    handle_auth,
)
from service.api.chat.online import (
    maybe_redis_subscribe_online,
    maybe_redis_unsubscribe_online,
    update_came_online_if_first_client,
    update_online_once,
    update_online_forever,
)
from service.api.chat.dailyintrolimit import (
    fetch_intro_limit_block,
)
from service.api.chat.chatutil import (
    fetch_is_skipped,
    fetch_is_shadow_banned,
    fetch_has_gold,
    format_timestamp,
    is_online,
    now_microseconds,
    fetch_id_from_username,
    redis_has_subscribers,
    redis_publish_many,
    REDIS_HOST,
    REDIS_PORT,
    REDIS_WORKER_CLIENT,
)
from service.api.chatprotocol.message import (
    AudioMessage,
    ChatMessage,
    Message,
    ReactionMessage,
    TypingMessage,
    gif_aware_body,
)
from service.api.chatprotocol import (
    InboxSnapshotQuery,
    HistoryQuery,
    MarkDisplayed,
    MarkVisitorsChecked,
    Ping,
    RegisterPushToken,
    RegisterWebPushSubscription,
    SaslAuth,
    SubscribeOnline,
    UnsubscribeOnline,
    VisitorsQuery,
    parse_incoming,
)
from service.api.chat.visitors import (
    get_visitors_snapshot,
    mark_visitors_checked,
)
from service.api.chatprotocol.outbound import (
    IncomingChat,
    IncomingReaction,
    IncomingTyping,
    MessageBlocked,
    MessageDelivered,
    MessageNotUnique,
    MessageTooLong,
    Outbound,
    Pong,
    ReactionBlocked,
    ReactionDelivered,
    RegistrationSuccessful,
    ServerError,
    answer_to_wire,
    from_bus,
)
from service.api.chat.questioncard import (
    fetch_card,
    fetch_question,
)
from service.api.chat.audiomessage import (
    transcode_and_put,
)
import redis.asyncio as redis
from fastapi import WebSocket, WebSocketDisconnect
from starlette.responses import PlainTextResponse
from starlette.websockets import WebSocketState
from service.api.ratelimit import (
    RateLimitExceeded,
    chat_request_rate_limit,
    check_chat_connect_limit,
    check_ip_and_account_limits,
    client_ip,
    inbox_rate_limit,
    max_refused_chat_requests,
    online_status_rate_limit,
)
import json
from serviceshared.antiabuse.antirude.chat import is_rude
from serviceshared.introscore import Q_PEOPLE, Person, score
from service.api.chat.verification import (
    missing_verification_level,
)

Q_HAS_MESSAGE = """
SELECT
    1
FROM
    messaged
WHERE
    subject_person_id = %(to_id)s AND object_person_id = %(from_id)s
"""

# Accounts are trusted after they've been around for a day. Verified accounts
# are trusted a bit sooner.
Q_IS_TRUSTED_ACCOUNT = """
SELECT
    1
FROM
    person
WHERE
    id = %(from_id)s
AND
    sign_up_time < now() - (interval '1 day') / power(verification_level_id, 2)
"""

logger = logging.getLogger(__name__)

MAX_MESSAGE_LEN = 5000

NON_ALPHANUMERIC_RE = regex.compile(r'[^\p{L}\p{N}]')
REPEATED_CHARACTERS_RE = regex.compile(r'(.)\1{1,}')


async def redis_forward_to_websocket(
    pubsub: redis.client.PubSub,
    websocket: WebSocket
) -> None:
    """
    Listens on the Redis subscription channel and forwards any messages to the
    connected websocket client, rendering each protocol-neutral bus payload to
    JSON. Closes the websocket when the connection's session is signed out.
    """
    try:
        async for message in pubsub.listen():
            if message is None or message.get("type") != "message":
                continue

            if message['channel'].startswith(SIGNED_OUT_CHANNEL_PREFIX):
                await websocket.close()
                return

            try:
                outbound = from_bus(message['data'])
                data = outbound.to_json()
            except:
                continue

            await websocket.send_text(data)
    except asyncio.CancelledError:
        raise
    except WebSocketDisconnect:
        pass
    except:
        logger.exception('Exception while forwarding to the websocket')


def normalize_message(message_str: str) -> str:
    message_str = message_str.lower()

    # Remove everything but non-alphanumeric characters
    message_str = NON_ALPHANUMERIC_RE.sub('', message_str)

    # Remove repeated characters
    message_str = REPEATED_CHARACTERS_RE.sub(r'\1', message_str)

    return message_str


def is_text_too_long(message: Message) -> bool:
    if isinstance(message, ChatMessage):
        return len(message.body) > MAX_MESSAGE_LEN
    else:
        return False


def estimated_used_count(measured_count: int, ramp_at: int = 3333) -> int:
    # TODO: When this is removed, the tests should be updated
    #
    # intro_hash tracking started after the app launched, so raw counts are
    # under-estimates; prorate to approximate what the true count would be.
    if measured_count <= 1:
        return measured_count

    app_launched = datetime(2023, 8, 26, 1, 5, 49, tzinfo=timezone.utc)
    intro_hash_counting_started = datetime(2026, 6, 3, 1, 18, 0, tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)

    seconds_since_app_launched = (
            now - app_launched).total_seconds()

    seconds_since_intro_hash_counting = (
            now - intro_hash_counting_started).total_seconds()

    prorating = seconds_since_app_launched / seconds_since_intro_hash_counting

    prorating_certainty = max(0, min(1, measured_count / ramp_at))

    return round(
            measured_count * (1 - prorating_certainty) +
            measured_count * (0 + prorating_certainty) * prorating)


def _positive_count(count: object) -> bool:
    return isinstance(count, int) and count > 0


@AsyncLruCache(ttl=1, cache_condition=_positive_count)
async def intro_use_count(message: Message) -> int:
    if isinstance(message, AudioMessage):
        return 0

    if isinstance(message, TypingMessage):
        return 0

    normalized = normalize_message(message.body)
    hashed = duohash.md5(normalized)

    params = dict(hash=hashed)

    async with api_tx('read committed') as tx:
        cursor = await tx.execute(Q_SELECT_INTRO_HASH, params)
        row = await cursor.fetchone()

    upsert_intro_hash(hashed)

    return row['used_count'] if row is not None else 0

@AsyncLruCache(cache_condition=lambda x: not x)
async def fetch_is_intro(from_id: int, to_id: int) -> bool:
    async with api_tx('read committed') as tx:
        await tx.execute(Q_HAS_MESSAGE, dict(from_id=from_id, to_id=to_id))
        row = await tx.fetchone()

    return not bool(row)

async def fetch_intro_score(from_id: int, to_id: int, body: str) -> float:
    async with api_tx('read committed') as tx:
        await tx.execute(Q_PEOPLE, dict(person_ids=[from_id, to_id]))
        people = {row['id']: Person(**row) for row in await tx.fetchall()}

    return await asyncio.to_thread(
        score, body, people[from_id], people[to_id], datetime.now(timezone.utc))

@AsyncLruCache(ttl=5)  # 5 seconds
async def fetch_is_trusted_account(from_id: int) -> bool:
    async with api_tx('read committed') as tx:
        await tx.execute(
                Q_IS_TRUSTED_ACCOUNT,
                dict(from_id=from_id))
        row = await tx.fetchone()

    return bool(row)

async def _chat_interaction_blocked(
    from_id: int,
    to_id: int,
) -> tuple[bool, str | None, str | None]:
    """
    Whether `from_id` may not currently interact with `to_id` (whether sending a
    message or reacting to one), as `(blocked, reason, subreason)`. `reason`
    and `subreason` are the client-facing `MessageBlocked` ones (None for a
    generic block) and are only meaningful when `blocked` is True. Each caller
    renders its own stanza (`MessageBlocked` or `ReactionBlocked`); only the
    gating rules are shared.
    """
    missing_level = await missing_verification_level(person_id=from_id)
    if missing_level is not None:
        return (
            True,
            'age-verification',
            'unverified-photos' if missing_level == 3 else None,
        )

    if await fetch_is_skipped(from_id=from_id, to_id=to_id):
        return True, None, None

    return False, None, None


async def _publish_inbox_entry(
    viewer_username: str,
    prospect_username: str,
    has_subscribers: bool | None = None,
) -> None:
    # An offline viewer gets the whole inbox via `duo_query_inbox` on reconnect.
    if not await is_online(viewer_username, has_subscribers):
        return

    await redis_publish_many(
        viewer_username,
        await get_inbox_entry(
            viewer_username=viewer_username,
            prospect_username=prospect_username))


async def _handle_reaction(
    parsed: ReactionMessage,
    from_username: str,
    connection_uuid: str,
) -> None:
    async def reject() -> None:
        await redis_publish_many(connection_uuid, [
            ReactionBlocked(stanza_id=parsed.stanza_id)
        ])

    reactor_copy_id = parsed.target_chat_message_id

    from_id = await fetch_id_from_username(from_username)
    if not from_id:
        return None

    target = await fetch_reaction_target(
        reactor_username=from_username,
        reactor_copy_id=reactor_copy_id,
    )
    if target is None:
        return await reject()

    partner_username = target.partner_username

    partner_id = await fetch_id_from_username(partner_username)
    if partner_id is None:
        return await reject()

    is_blocked, _, _ = await _chat_interaction_blocked(
        from_id=from_id,
        to_id=partner_id,
    )
    if is_blocked:
        return await reject()

    deliver_to_partner = not await fetch_is_shadow_banned(from_id)

    reacted_at_microseconds = now_microseconds()

    stored = await store_reaction(
        reactor_username=from_username,
        partner_username=partner_username,
        reactor_id=from_id,
        partner_id=partner_id,
        reactor_copy_id=reactor_copy_id,
        emoji=parsed.emoji,
        previous_reaction=target.previous_reaction,
        target_body=target.target_body,
        timestamp_microseconds=reacted_at_microseconds,
        deliver_to_recipient=deliver_to_partner,
    )

    if stored is None:
        return await reject()

    stamp = format_timestamp(reacted_at_microseconds)

    partner_has_subscribers = await redis_has_subscribers(
        REDIS_WORKER_CLIENT, partner_username)

    if stored.partner_inbox_updated:
        await _publish_inbox_entry(
            viewer_username=partner_username,
            prospect_username=from_username,
            has_subscribers=partner_has_subscribers)

    if stored.reactor_inbox_updated:
        await _publish_inbox_entry(
            viewer_username=from_username,
            prospect_username=partner_username)

    if deliver_to_partner:
        await redis_publish_many(partner_username, [
            IncomingReaction(
                from_username=from_username,
                to_username=partner_username,
                mam_id=encode_chat_message_id(
                    sibling_chat_message_id(reactor_copy_id)),
                emoji=parsed.emoji,
                stamp=stamp,
            )
        ])

    if stored.partner_inbox_updated and stored.is_new_visible_reaction:
        enqueue_notification_due(partner_id, 'chat')
        await send_reaction_notifications(
            from_id=from_id,
            partner_id=partner_id,
            partner_username=partner_username,
            emoji=parsed.emoji,
            target_body=target.target_body,
            has_subscribers=partner_has_subscribers)

    await redis_publish_many(connection_uuid, [
        ReactionDelivered(stanza_id=parsed.stanza_id, stamp=stamp)
    ])


async def process_text(
    websocket: WebSocket,
    session: Session,
    pubsub: redis.client.PubSub,
    text: str
) -> object | None:
    from_username = session.username
    connection_uuid = session.connection_uuid

    parsed = parse_incoming(text)

    match parsed:
        case SubscribeOnline(uuids) | UnsubscribeOnline(uuids):
            rate_limit, cost = online_status_rate_limit, len(uuids)
        case InboxSnapshotQuery():
            rate_limit, cost = inbox_rate_limit, 1
        case _:
            rate_limit, cost = chat_request_rate_limit, 1

    await check_ip_and_account_limits(
        websocket,
        rate_limit,
        scope=type(parsed).__name__,
        account_key=lambda _: from_username or connection_uuid,
        cost=cost,
    )

    if parsed is None:
        return None

    if isinstance(parsed, SaslAuth):
        return await redis_publish_many(
                connection_uuid,
                await handle_auth(parsed, session))

    if isinstance(parsed, Ping):
        return await redis_publish_many(connection_uuid, [Pong()])

    # Online-status subscriptions are handled before the authentication gate so
    # that logged-out viewers can see the online status of public profiles. The
    # subscription handler itself restricts unauthenticated viewers to profiles
    # which have opted in to `public_profile`.
    if isinstance(parsed, SubscribeOnline):
        return await redis_publish_many(
                connection_uuid,
                await maybe_redis_subscribe_online(
                    from_username=from_username,
                    to_usernames=parsed.uuids,
                    redis_client=REDIS_WORKER_CLIENT,
                    pubsub=pubsub,
                    session=session))

    if isinstance(parsed, UnsubscribeOnline):
        return await redis_publish_many(
                connection_uuid,
                await maybe_redis_unsubscribe_online(
                    usernames=parsed.uuids,
                    pubsub=pubsub,
                    session=session))

    if not from_username:
        return None

    if isinstance(parsed, RegisterPushToken):
        if register_push_token(parsed, session.session_token_hash):
            return await redis_publish_many(
                    connection_uuid, [RegistrationSuccessful()])
        return None

    if isinstance(parsed, RegisterWebPushSubscription):
        registered = register_web_push_subscription(
                parsed, session.session_token_hash)
        return await redis_publish_many(
                connection_uuid,
                [RegistrationSuccessful()] if registered else [])

    if isinstance(parsed, HistoryQuery):
        return await redis_publish_many(
                connection_uuid,
                await get_conversation(parsed, from_username))

    if isinstance(parsed, InboxSnapshotQuery):
        return await redis_publish_many(
                connection_uuid,
                await get_inbox_snapshot(from_username))

    if isinstance(parsed, VisitorsQuery):
        return await redis_publish_many(
                connection_uuid,
                await get_visitors_snapshot(from_username))

    if isinstance(parsed, MarkVisitorsChecked):
        await mark_visitors_checked(username=from_username, when=parsed.when)
        return None

    if isinstance(parsed, MarkDisplayed):
        displayed_to = parsed.to_username

        reader_id = await fetch_id_from_username(from_username)
        publish_receipt = (
            reader_id is not None and
            not await fetch_is_shadow_banned(reader_id) and
            await fetch_has_gold(displayed_to)
        )

        mark_displayed(
            from_username=from_username,
            to_username=displayed_to,
            publish_receipt=publish_receipt,
        )
        return None

    if isinstance(parsed, ReactionMessage):
        await _handle_reaction(
            parsed=parsed,
            from_username=from_username,
            connection_uuid=connection_uuid,
        )
        return None

    maybe_message = parsed if isinstance(parsed, Message) else None

    if not maybe_message:
        return None

    stanza_id = maybe_message.stanza_id

    to_username = maybe_message.to_username

    from_id = await fetch_id_from_username(from_username)

    if not from_id:
        return None

    to_id = await fetch_id_from_username(to_username)

    if not to_id:
        return None

    question_id = (
        maybe_message.question_id
        if isinstance(maybe_message, ChatMessage)
        else None)

    if (
        isinstance(maybe_message, ChatMessage) and
        question_id is not None and
        await fetch_question(question_id) is None
    ):
        maybe_message = dataclasses.replace(maybe_message, question_id=None)
        question_id = None

    # Shadow-banned senders perceive the app as normal -- validation runs as
    # usual and their own client/storage behave normally -- but nothing they
    # send reaches the recipient: no real-time delivery, push notification, or
    # recipient-side storage. Their own copy (messages + chats list) is still
    # stored so their conversation history persists when they navigate back to
    # it.
    is_shadow_banned = await fetch_is_shadow_banned(from_id)

    is_blocked, block_reason, block_subreason = await _chat_interaction_blocked(
        from_id=from_id,
        to_id=to_id,
    )
    if is_blocked:
        return await redis_publish_many(connection_uuid, [
            MessageBlocked(
                stanza_id=stanza_id,
                reason=block_reason,
                subreason=block_subreason,
            )
        ])

    if isinstance(maybe_message, TypingMessage):
        # A shadow-banned sender's typing indicator must not reach the recipient.
        if is_shadow_banned:
            return None

        return await redis_publish_many(to_username, [
            IncomingTyping(
                from_username=from_username,
                to_username=to_username,
                stanza_id=maybe_message.stanza_id,
            )
        ])

    if is_text_too_long(maybe_message):
        return await redis_publish_many(connection_uuid, [
            MessageTooLong(stanza_id=stanza_id)
        ])

    is_intro = await fetch_is_intro(from_id=from_id, to_id=to_id)

    if \
            is_intro and \
            is_spam_message(maybe_message) and \
            not await fetch_is_trusted_account(from_id=from_id):
        return await redis_publish_many(connection_uuid, [
            MessageBlocked(stanza_id=stanza_id, reason='spam')
        ])

    intro_limit_block = (
        await fetch_intro_limit_block(from_id=from_id, stanza_id=stanza_id)
        if is_intro else None
    )

    if intro_limit_block is not None:
        return await redis_publish_many(connection_uuid, [intro_limit_block])

    used_count = await intro_use_count(maybe_message) if is_intro else 0
    if is_intro and used_count > 0:
        return await redis_publish_many(connection_uuid, [
            MessageNotUnique(
                stanza_id=stanza_id,
                used_count=estimated_used_count(used_count),
            )
        ])

    # The same instant is used to stamp the stored message and the delivery
    # receipt, so the sender's client can timestamp its own message in server
    # time (rather than its possibly-skewed local clock). This keeps read
    # receipts, which are compared against this timestamp, accurate.
    sent_at_microseconds = now_microseconds()
    sent_at_stamp = format_timestamp(sent_at_microseconds)

    inbox_settings = (
        await fetch_inbox_settings(to_username) if is_intro else None)

    hidden = (
        inbox_settings is not None and
        inbox_settings['hide_rude_intros'] and (
            await fetch_inbox_flag(
                viewer_username=to_username,
                prospect_username=from_username,
                flag='hidden') or
            await asyncio.to_thread(is_rude, maybe_message.body)))

    is_silent = hidden or (
        inbox_settings is not None and
        await asyncio.to_thread(
            find_hidden_word,
            gif_aware_body(maybe_message.body),
            inbox_settings['hidden_words']) is not None)

    intro_score = (
        await fetch_intro_score(from_id, to_id, maybe_message.body)
        if is_intro and not hidden
        else None)

    is_restarting_deleted = not is_intro and await fetch_inbox_flag(
        viewer_username=from_username,
        prospect_username=to_username,
        flag='deleted')

    async def store_audio_and_notify() -> None:
        if \
                isinstance(maybe_message, AudioMessage) and \
                not await transcode_and_put(
                    uuid=maybe_message.audio_uuid,
                    audio_base64=maybe_message.audio_base64,
                ):
            await redis_publish_many(connection_uuid, [
                ServerError(stanza_id=stanza_id)
            ])
            return None

        audio_uuid = (
                maybe_message.audio_uuid
                if isinstance(maybe_message, AudioMessage)
                else None)

        sender_copy_id = microseconds_to_chat_message_id(sent_at_microseconds)
        sender_chat_message_id = encode_chat_message_id(sender_copy_id)
        recipient_chat_message_id = encode_chat_message_id(
            sibling_chat_message_id(sender_copy_id))

        card = (
            await fetch_card(
                question_id=question_id,
                viewer_id=to_id,
                partner_id=from_id,
            )
            if question_id is not None
            else None)

        delivery_message = IncomingChat(
            from_username=from_username,
            to_username=to_username,
            stanza_id=maybe_message.stanza_id,
            body=maybe_message.body,
            audio_uuid=audio_uuid,
            mam_id=recipient_chat_message_id,
            question_id=question_id if card else None,
            question=card.question if card else None,
            question_topic=card.topic if card else None,
            viewer_answer=answer_to_wire(card.viewer_answer) if card else None,
            viewer_answer_public=card.viewer_answer_public if card else None,
            partner_answer=answer_to_wire(card.partner_answer) if card else None,
        )

        immediate_data = await fetch_immediate_data(
                from_id=from_id,
                to_id=to_id,
                is_intro=is_intro)

        to_has_subscribers = (
            None
            if is_shadow_banned
            else await redis_has_subscribers(REDIS_WORKER_CLIENT, to_username))

        response = MessageDelivered(
            stanza_id=stanza_id,
            stamp=sent_at_stamp,
            audio_uuid=(
                maybe_message.audio_uuid
                if isinstance(maybe_message, AudioMessage)
                else None),
            mam_id=sender_chat_message_id,
        )

        # Don't deliver to the recipient when the sender is shadow-banned; the
        # sender still gets their delivery receipt below.
        if not is_shadow_banned:
            # The complete inbox entry goes out before the message itself so
            # that by the time the recipient's client reacts to the message,
            # its inbox already has the sender's info. This runs after the
            # message is stored, so the entry reflects the new message.
            await _publish_inbox_entry(
                viewer_username=to_username,
                prospect_username=from_username,
                has_subscribers=to_has_subscribers)

            await redis_publish_many(to_username, [delivery_message])

        if not is_shadow_banned and not is_silent:
            enqueue_notification_due(to_id, 'intro' if is_intro else 'chat')
            await send_notifications(
                from_id=from_id,
                to_username=to_username,
                message=maybe_message.body,
                is_intro=is_intro,
                immediate_data=immediate_data,
                has_subscribers=to_has_subscribers,
            )

        if is_restarting_deleted:
            await _publish_inbox_entry(
                viewer_username=from_username,
                prospect_username=to_username)

        await redis_publish_many(connection_uuid, [response])

    store_message(
        from_username=from_username,
        to_username=to_username,
        from_id=from_id,
        to_id=to_id,
        msg_id=stanza_id,
        message=maybe_message,
        is_intro=is_intro,
        deliver_to_recipient=not is_shadow_banned,
        hidden=hidden,
        intro_score=intro_score,
        callback=store_audio_and_notify,
        timestamp_microseconds=sent_at_microseconds)
    return None


async def process_websocket_messages(websocket: WebSocket) -> None:
    ip = client_ip(websocket)

    try:
        await check_chat_connect_limit(websocket)
    except RateLimitExceeded:
        logger.info(f'Chat connection rejected: rate limited; ip={ip}')
        if 'websocket.http.response' in websocket.scope.get('extensions', {}):
            await websocket.send_denial_response(
                PlainTextResponse('Too Many Requests', status_code=429))
        else:
            await websocket.close(code=1013)
        return

    await websocket.accept(subprotocol='json')

    connected_at = datetime.utcnow()

    session = Session()

    refused_requests = 0

    def log_closed(reason: str) -> None:
        duration = (datetime.utcnow() - connected_at).total_seconds()
        logger.info(
            f'Chat connection closed: '
            f'ip={ip}; '
            f'username={session.username}; '
            f'duration={duration:.1f}s; '
            f'refused_requests={refused_requests}; '
            f'reason={reason}'
        )

    redis_websocket_client: redis.Redis = redis.Redis(
            host=REDIS_HOST,
            port=REDIS_PORT,
            decode_responses=True)

    pubsub = redis_websocket_client.pubsub()

    await pubsub.subscribe(session.connection_uuid)

    # asyncio.create_task requires some manual memory management!
    # https://docs.python.org/3/library/asyncio-task.html#asyncio.create_task
    # https://github.com/python/cpython/issues/91887
    update_online_task = None

    redis_forward_to_websocket_task = asyncio.create_task(
            redis_forward_to_websocket(pubsub, websocket))

    is_subscribed_by_username = False

    try:
        while True:
            # A send that failed in `redis_forward_to_websocket` flips the
            # websocket's application_state to DISCONNECTED, after which
            # `receive_text` raises RuntimeError instead of WebSocketDisconnect.
            if websocket.application_state != WebSocketState.CONNECTED:
                log_closed('client disconnected during send')
                break

            text = await websocket.receive_text()

            try:
                await asyncio.shield(
                    process_text(
                        websocket=websocket,
                        session=session,
                        pubsub=pubsub,
                        text=text))
            except RateLimitExceeded:
                refused_requests += 1

                if not session.username or refused_requests == max_refused_chat_requests:
                    log_closed('rate limited')
                    break

            if not update_online_task and session.username:
                # This runs before the `pubsub.subscribe(session.username)`
                # below, which is what counts as a connected client, so at
                # this point the subscriber count still excludes this
                # connection.
                await update_came_online_if_first_client(
                    redis_client=REDIS_WORKER_CLIENT,
                    session=session,
                )

                update_online_task = asyncio.create_task(
                    update_online_forever(
                        redis_client=REDIS_WORKER_CLIENT,
                        session=session,
                    )
                )


            if (
                not is_subscribed_by_username
                and session.username
                and session.session_token_hash
            ):
                await pubsub.subscribe(
                    session.username,
                    signed_out_channel(session.session_token_hash),
                )
                is_subscribed_by_username = True
    except WebSocketDisconnect as e:
        log_closed(f'client disconnected (code={e.code})')
    except asyncio.CancelledError:
        log_closed('cancelled at shutdown')
        raise
    except:
        log_closed('exception')
        logger.exception(
            f'Exception while processing for username: {session.username}')
    finally:
        if update_online_task:
            update_online_task.cancel()

            try:
                await update_online_task
            except asyncio.CancelledError:
                pass

            # Drop this connection's subscription to the user's own channel
            # before counting subscribers, so the count only reflects the
            # user's other connections. If another client is still connected,
            # the user stays 'online'; only losing the last connection demotes
            # them to 'online-recently'.
            if is_subscribed_by_username and session.username:
                try:
                    await pubsub.unsubscribe(session.username)
                except:
                    logger.exception('Exception while unsubscribing')

            try:
                await update_online_once(
                    redis_client=REDIS_WORKER_CLIENT,
                    session=session,
                    online=bool(
                        session.username and
                        await redis_has_subscribers(
                            REDIS_WORKER_CLIENT, session.username)),
                )
            except asyncio.CancelledError:
                pass

        if redis_forward_to_websocket_task:
            redis_forward_to_websocket_task.cancel()
            try:
                await redis_forward_to_websocket_task
            except asyncio.CancelledError:
                pass

        await pubsub.close()
        await redis_websocket_client.close()
