"""
Reads and writes the message archive.

`chat_message.question_id` has no foreign key on purpose: messages are inserted
in shared batches, so one bad reference would abort the whole batch. The chat
server validates question ids before storing instead. Card answers are joined
fresh on every fetch, so a partner answer deleted or made private since the
message was sent simply disappears; the viewer's own answer is unfiltered (it's
theirs, and seeds the client's answer store).
"""
from dataclasses import dataclass
from serviceshared.database import Tx, api_tx
from service.api.qanda import ANSWER_VISIBLE_TO_OTHERS
from service.api.chat.chatutil import (
    fetch_has_gold,
    format_datetime,
    format_timestamp,
)
from service.api.chatprotocol.inbound import HistoryQuery
from service.api.chatprotocol.chat_message_id import (
    decode_chat_message_id,
    encode_chat_message_id,
)
from service.api.chatprotocol.outbound import (
    HistoryEnd,
    HistoryResult,
    Outbound,
    ReadReceipt,
    answer_to_wire,
)
import uuid


Q_INSERT_MESSAGE = """
INSERT INTO
    chat_message (
        id,
        prospect_uuid,
        direction,
        audio_uuid,
        body,
        stanza_id,
        question_id,
        person_id
    )
-- The sender's archive copy (direction 'O') is always stored. The recipient's
-- copy (direction 'I') is skipped when %(deliver_to_recipient)s is false (the
-- sender is shadow-banned), so the message never lands in the recipient's
-- archive.
SELECT
    %(id)s::BIGINT,
    %(to_uuid)s,
    'O'::message_direction,
    %(audio_uuid)s,
    %(body)s,
    %(stanza_id)s,
    %(question_id)s::SMALLINT,
    (SELECT id FROM person WHERE uuid = %(from_uuid)s)
UNION ALL
SELECT
    %(id)s::BIGINT + 1,
    %(from_uuid)s,
    'I'::message_direction,
    %(audio_uuid)s,
    %(body)s,
    %(stanza_id)s,
    %(question_id)s::SMALLINT,
    (SELECT id FROM person WHERE uuid = %(to_uuid)s)
WHERE
    %(deliver_to_recipient)s::BOOLEAN
"""


Q_SELECT_MESSAGE = f"""
WITH page AS (
    SELECT
        chat_message.id,
        chat_message.direction,
        chat_message.stanza_id,
        chat_message.body,
        chat_message.audio_uuid,
        chat_message.reaction,
        chat_message.question_id,
        chat_message.person_id AS viewer_id
    FROM
        chat_message
    WHERE
        chat_message.person_id = (
            SELECT id FROM person WHERE uuid = %(from_uuid)s
        )
    AND
        chat_message.prospect_uuid = %(to_uuid)s
    AND chat_message.id < COALESCE(
        %(before_id)s,
        9223372036854775807
    )
    AND
        chat_message.id >= COALESCE((
            SELECT
                (deleted_up_to + 1) << 8
            FROM
                inbox
            WHERE
                person_uuid = %(from_uuid)s
            AND
                prospect_uuid = %(to_uuid)s
        ), 0)
    ORDER BY
        chat_message.id DESC
    LIMIT
        LEAST(50, COALESCE(%(max)s, 50))
),
partner AS (
    SELECT
        id AS partner_id
    FROM
        person
    WHERE
        uuid = %(to_uuid)s
)
SELECT
    page.*,
    question.question AS question,
    question.topic AS question_topic,
    viewer_answer.answer AS viewer_answer,
    viewer_answer.public_ AS viewer_answer_public,
    partner_answer.answer AS partner_answer
FROM
    page
LEFT JOIN
    partner
ON
    TRUE
LEFT JOIN
    question
ON
    question.id = page.question_id
LEFT JOIN LATERAL (
    SELECT
        answer.answer,
        answer.public_
    FROM
        answer
    WHERE
        answer.person_id = page.viewer_id
    AND
        answer.question_id = page.question_id
) AS viewer_answer
ON
    page.question_id IS NOT NULL
LEFT JOIN LATERAL (
    SELECT
        answer.answer
    FROM
        answer
    WHERE
        answer.person_id = partner.partner_id
    AND
        answer.question_id = page.question_id
    AND
        {ANSWER_VISIBLE_TO_OTHERS}
) AS partner_answer
ON
    page.question_id IS NOT NULL
ORDER BY
    page.id
"""


Q_SELECT_DISPLAYED_AT = f"""
SELECT
    displayed_at
FROM
    inbox
WHERE
    person_uuid = %(partner_uuid)s
AND
    prospect_uuid = %(viewer_uuid)s
"""


@dataclass(frozen=True)
class StoreChatMessageJob:
    timestamp_microseconds: int
    from_username: str
    to_username: str
    id: str
    message_body: str
    audio_uuid: str | None
    deliver_to_recipient: bool = True
    question_id: int | None = None


async def get_conversation(
    query: HistoryQuery,
    from_username: str,
) -> list[Outbound]:
    return await _get_conversation(
        query=query,
        from_username=from_username,
        to_username=query.with_username,
    )


async def process_store_chat_message_batch(
    tx: Tx,
    batch: list[StoreChatMessageJob],
) -> None:
    params_seq = [
        dict(
            id=microseconds_to_chat_message_id(message.timestamp_microseconds),
            to_uuid=uuid.UUID(message.to_username),
            from_uuid=uuid.UUID(message.from_username),
            audio_uuid=message.audio_uuid,
            body=message.message_body,
            stanza_id=message.id,
            question_id=message.question_id,
            deliver_to_recipient=message.deliver_to_recipient,
        )
        for message in batch
    ]

    await tx.executemany(Q_INSERT_MESSAGE, params_seq)


async def _get_conversation(
    query: HistoryQuery,
    from_username: str,
    to_username: str
) -> list[Outbound]:
    before_id = decode_chat_message_id(query.before) if query.before else None

    params = dict(
        from_uuid=uuid.UUID(from_username),
        to_uuid=uuid.UUID(to_username),
        before_id=before_id,
        max=query.max,
    )

    async with api_tx('read committed') as tx:
        await tx.execute(Q_SELECT_MESSAGE, params)
        rows = await tx.fetchall()

    messages: list[Outbound] = []
    for row in rows:
        row_id = row['id']

        # From and to are the same on the envelope because the iq query was
        # made by `from_username` and the result is sent back to them.
        if row['direction'] == 'O':
            msg_from, msg_to = from_username, to_username
        else:
            msg_from, msg_to = to_username, from_username

        reaction = row['reaction']
        reaction_from = None
        if reaction is not None:
            reaction_from = 'self' if row['direction'] == 'I' else 'other'

        messages.append(HistoryResult(
            viewer_username=from_username,
            query_id=query.query_id,
            result_id=encode_chat_message_id(row_id),
            forwarded_id=str(uuid.uuid4()),
            stamp=chat_message_id_to_timestamp(row_id),
            msg_from_username=msg_from,
            msg_to_username=msg_to,
            stanza_id=row['stanza_id'],
            body=row['body'],
            audio_uuid=row['audio_uuid'],
            reaction=reaction,
            reaction_from=reaction_from,
            question_id=row['question_id'],
            question=row['question'],
            question_topic=row['question_topic'],
            viewer_answer=answer_to_wire(row['viewer_answer']),
            viewer_answer_public=row['viewer_answer_public'],
            partner_answer=answer_to_wire(row['partner_answer']),
        ))

    # The receipt belongs under the most recent outgoing message, so it's only
    # needed on the first (most recent) page, not on older pages fetched while
    # scrolling up.
    receipt = None if query.before else await _maybe_read_receipt(
        viewer=from_username,
        partner=to_username,
    )
    if receipt:
        messages.append(receipt)

    messages.append(HistoryEnd(
        viewer_username=from_username,
        query_id=query.query_id,
    ))

    return messages


async def _maybe_read_receipt(viewer: str, partner: str) -> Outbound | None:
    if not await fetch_has_gold(viewer):
        return None

    async with api_tx('read committed') as tx:
        await tx.execute(
            Q_SELECT_DISPLAYED_AT,
            dict(partner_uuid=uuid.UUID(partner), viewer_uuid=uuid.UUID(viewer)),
        )
        row = await tx.fetchone()

    if not row or not row['displayed_at']:
        return None

    return ReadReceipt(
        from_username=partner,
        to_username=viewer,
        stamp=format_datetime(row['displayed_at']),
    )


def microseconds_to_chat_message_id(microseconds: int) -> int:
    return microseconds << 8


def chat_message_id_to_microseconds(chat_message_id: int) -> int:
    return chat_message_id >> 8


def sibling_chat_message_id(chat_message_id: int) -> int:
    """
    The id of the *other* archive copy of the same message. A message is stored
    as two rows whose ids differ only in the low bit: the sender copy is
    `microseconds_to_chat_message_id(...)` and the recipient copy is that `+ 1`
    (see `Q_INSERT_MESSAGE`). Toggling the low bit therefore maps either copy to
    its sibling.
    """
    return chat_message_id ^ 1


def chat_message_id_to_timestamp(id: int) -> str:
    return format_timestamp(chat_message_id_to_microseconds(id))
