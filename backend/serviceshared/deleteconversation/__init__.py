from uuid import UUID

from serviceshared.constants import LSERVER
from serviceshared.database import Tx

Q_DELETE_CONVERSATION = """
INSERT INTO inbox (
    luser,
    remote_bare_jid,
    body,
    direction,
    timestamp,
    unread_count,
    deleted_up_to
)
SELECT
    %(subject_uuid)s::TEXT,
    %(object_jid)s::TEXT,
    '',
    'O',
    max(timestamp),
    0,
    max(timestamp)
FROM (
    SELECT
        max(id) >> 8 AS timestamp
    FROM
        mam_message
    WHERE
        person_id = (
            SELECT id FROM person WHERE uuid = %(subject_uuid)s
        )
    AND
        remote_bare_jid = %(object_uuid)s::TEXT
    UNION ALL
    SELECT
        timestamp
    FROM
        inbox
    WHERE
        luser = %(subject_uuid)s::TEXT
    AND
        remote_bare_jid = %(object_jid)s::TEXT
) AS last_message
HAVING
    max(timestamp) IS NOT NULL
ON CONFLICT (luser, remote_bare_jid) DO UPDATE SET
    deleted_up_to = EXCLUDED.deleted_up_to,
    unread_count = 0,
    hidden = FALSE,
    intro_score = NULL
"""


async def delete_conversation(
    tx: Tx,
    subject_uuid: UUID,
    object_uuid: UUID,
) -> None:
    await tx.execute(Q_DELETE_CONVERSATION, dict(
        subject_uuid=subject_uuid,
        object_uuid=object_uuid,
        object_jid=f'{object_uuid}@{LSERVER}',
    ))
