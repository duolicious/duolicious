from service.api.chat.messagestorage.inbox import (
        UpsertConversationJob,
        clear_inbox_reaction,
        process_upsert_conversation_batch,
        set_inbox_reaction,
)
from service.api.chat.messagestorage.mam import (
        mam_message_id_to_microseconds,
        process_store_mam_message_batch,
        StoreMamMessageJob)
from service.api.chat.messagestorage.minorconfession import (
        minor_confession_batcher)
from service.api.chat.messagestorage.reaction import set_mam_reaction
from service.api.chat.messagestorage.setmessaged import (
        process_set_messaged_batch,
        SetMessagedJob)
from serviceshared.batcher import Batcher
from serviceshared.database import api_tx, lock_people
from service.api.chatprotocol.timestamp import now_microseconds
from service.api.chatprotocol.message import AudioMessage, ChatMessage
from typing import Awaitable, Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class StoreMessageJob:
    store_mam_message_job: StoreMamMessageJob
    upsert_conversation_job: UpsertConversationJob
    messaged_job: SetMessagedJob


def store_message(
    from_username: str,
    to_username: str,
    from_id: int,
    to_id: int,
    msg_id: str,
    message: ChatMessage | AudioMessage,
    is_intro: bool,
    callback: Callable[[], None] | Callable[[], Awaitable[None]] | None = None,
    timestamp_microseconds: int | None = None,
    deliver_to_recipient: bool = True,
    hidden: bool = False,
    intro_score: float | None = None,
) -> None:
    if timestamp_microseconds is None:
        timestamp_microseconds = now_microseconds()

    job = StoreMessageJob(
        store_mam_message_job=StoreMamMessageJob(
            timestamp_microseconds=timestamp_microseconds,
            from_username=from_username,
            to_username=to_username,
            id=msg_id,
            message_body=message.body,
            audio_uuid=(
                message.audio_uuid
                if isinstance(message, AudioMessage)
                else None
            ),
            question_id=(
                message.question_id
                if isinstance(message, ChatMessage)
                else None
            ),
            deliver_to_recipient=deliver_to_recipient,
        ),
        upsert_conversation_job=UpsertConversationJob(
            from_username=from_username,
            to_username=to_username,
            msg_id=msg_id,
            body=message.body,
            timestamp=timestamp_microseconds,
            deliver_to_recipient=deliver_to_recipient,
            hidden=hidden,
            intro_score=intro_score,
        ),
        messaged_job=SetMessagedJob(
            from_id=from_id,
            to_id=to_id,
            is_intro=is_intro,
            reaction_or_chat='chat',
        ),
    )

    _store_message_batcher.enqueue(job, callback)


@dataclass(frozen=True)
class StoredReaction:
    # A nonempty emoji that differs from the previous one; drives the
    # partner's push notification.
    is_new_visible_reaction: bool
    reactor_inbox_updated: bool
    partner_inbox_updated: bool


async def store_reaction(
    reactor_username: str,
    partner_username: str,
    reactor_id: int,
    partner_id: int,
    reactor_copy_id: int,
    emoji: str,
    previous_reaction: str | None,
    target_body: str,
    timestamp_microseconds: int,
    deliver_to_recipient: bool,
) -> StoredReaction | None:
    """
    Stores a reaction the way `store_message` stores a message: the archive
    write, both inbox rows and the `messaged` upsert commit in one
    transaction, so the archive can never show a reaction the inboxes missed.
    Synchronous (no batcher) because the caller rejects invalid targets and
    publishes the updated inbox entries immediately. Returns None when the
    target isn't a message the reactor received; the `messaged` upsert unhides
    the conversation in the partner's inbox when the reactor never replied.
    """
    is_new_visible_reaction = bool(emoji) and emoji != previous_reaction

    async with api_tx('read committed') as tx:
        await lock_people(tx, ids=[reactor_id, partner_id])
        stored = await set_mam_reaction(
            tx,
            reactor_username=reactor_username,
            partner_username=partner_username,
            reactor_copy_id=reactor_copy_id,
            emoji=emoji,
            deliver_to_recipient=deliver_to_recipient,
        )

        if not stored:
            return None

        if is_new_visible_reaction:
            inbox_reaction = await set_inbox_reaction(
                tx,
                reactor_username=reactor_username,
                partner_username=partner_username,
                reaction_target_mam_id=reactor_copy_id,
                emoji=emoji,
                target_body=target_body,
                target_timestamp=mam_message_id_to_microseconds(
                    reactor_copy_id),
                timestamp=timestamp_microseconds,
                deliver_to_recipient=deliver_to_recipient,
            )
            await process_set_messaged_batch(tx, [
                SetMessagedJob(
                    from_id=reactor_id,
                    to_id=partner_id,
                    is_intro=False,
                    reaction_or_chat='reaction',
                )
            ])
            return StoredReaction(
                is_new_visible_reaction=True,
                reactor_inbox_updated=inbox_reaction.reactor_updated,
                partner_inbox_updated=inbox_reaction.partner_updated,
            )

        if not emoji:
            cleared = await clear_inbox_reaction(
                tx,
                reactor_username=reactor_username,
                partner_username=partner_username,
                reaction_target_mam_id=reactor_copy_id,
                deliver_to_recipient=deliver_to_recipient,
            )
            return StoredReaction(
                is_new_visible_reaction=False,
                reactor_inbox_updated=cleared.reactor_reverted,
                partner_inbox_updated=cleared.partner_reverted,
            )

        return StoredReaction(
            is_new_visible_reaction=False,
            reactor_inbox_updated=False,
            partner_inbox_updated=False,
        )


async def _process_store_message_batch(batch: list[StoreMessageJob]) -> None:
    store_mam_message_jobs = [
            job.store_mam_message_job
            for job in batch]

    upsert_conversation_jobs = [
            job.upsert_conversation_job
            for job in batch]

    messaged_jobs = [
            job.messaged_job
            for job in batch]

    async with api_tx('read committed') as tx:
        await lock_people(tx, ids={
            person_id
            for job in messaged_jobs
            for person_id in (job.from_id, job.to_id)
        })
        await process_store_mam_message_batch(tx, store_mam_message_jobs)
        await process_upsert_conversation_batch(tx, upsert_conversation_jobs)
        await process_set_messaged_batch(tx, messaged_jobs)

    for job in store_mam_message_jobs:
        minor_confession_batcher.enqueue(job)

_store_message_batcher = Batcher[StoreMessageJob](
    process_fn=_process_store_message_batch,
    flush_interval=0.1,
    max_batch_size=1000,
)
