CREATE SCHEMA IF NOT EXISTS scratch_kv;

DROP TABLE IF EXISTS scratch_kv.msg;
CREATE UNLOGGED TABLE scratch_kv.msg AS
SELECT DISTINCT ON (s, r, mid)
    s, r, mid,
    to_timestamp((mid >> 8) / 1e6)::timestamp AS ts
FROM (
    SELECT
        chat_message.person_id AS s,
        person.id AS r,
        chat_message.id AS mid
    FROM chat_message
    JOIN person ON person.uuid = chat_message.prospect_uuid
    WHERE chat_message.direction = 'O'
    UNION ALL
    SELECT
        person.id AS s,
        chat_message.person_id AS r,
        chat_message.id AS mid
    FROM chat_message
    JOIN person ON person.uuid = chat_message.prospect_uuid
    WHERE chat_message.direction = 'I'
) t
ORDER BY s, r, mid;
CREATE INDEX ON scratch_kv.msg (s, r);
ANALYZE scratch_kv.msg
