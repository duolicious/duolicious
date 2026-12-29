Q_POSITION = """
SELECT
    person_id,
    remote_bare_jid,
    id,
    finished,
    (SELECT max(person_id) FROM mam_message) AS last_person_id
FROM
    chat_message_copy
FOR UPDATE
"""

Q_COPY_BATCH = """
WITH batch AS (
    SELECT
        *
    FROM
        mam_message
    WHERE
        (person_id, remote_bare_jid, id) >
        (%(person_id)s, %(remote_bare_jid)s, %(id)s)
    ORDER BY
        person_id,
        remote_bare_jid,
        id
    LIMIT
        1000
), copied AS (
    INSERT INTO chat_message (
        id,
        person_id,
        prospect_uuid,
        direction,
        question_id,
        audio_uuid,
        body,
        stanza_id,
        reaction
    )
    SELECT
        id,
        person_id,
        remote_bare_jid::UUID,
        direction,
        question_id,
        audio_uuid,
        body,
        stanza_id,
        reaction
    FROM
        batch
    WHERE
        length(remote_bare_jid) = 36
    ON CONFLICT DO NOTHING
)
SELECT
    person_id,
    remote_bare_jid,
    id
FROM
    batch
ORDER BY
    person_id DESC,
    remote_bare_jid DESC,
    id DESC
LIMIT
    1
"""

Q_SET_POSITION = """
UPDATE
    chat_message_copy
SET
    person_id = %(person_id)s,
    remote_bare_jid = %(remote_bare_jid)s,
    id = %(id)s
"""

Q_SET_FINISHED = """
UPDATE chat_message_copy SET finished = TRUE
"""
