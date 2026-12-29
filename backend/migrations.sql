-- Schema migrations, applied on every boot (see service/api/bootstrap.py),
-- after init-api.sql has created the base schema on a fresh database. Because
-- this file re-runs against an already-migrated database each time, every
-- statement here MUST be idempotent -- use IF NOT EXISTS / IF EXISTS (or an
-- equivalent guard) so re-running is a no-op.
--
-- Every change here must ALSO be made to init-api.sql, which is the schema a
-- fresh database is created from (this file only reaches existing databases).
-- init-api.sql is the source of truth for the current schema; migrations.sql
-- carries the same change to already-created databases.
--
-- Once a migration has run on production, it is generally fine to delete it
-- from this file: init-api.sql already carries the change for fresh databases.

CREATE OR REPLACE FUNCTION
    copy_to_chat_message()
RETURNS TRIGGER AS $$
BEGIN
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
    VALUES (
        NEW.id,
        NEW.person_id,
        NEW.remote_bare_jid::UUID,
        NEW.direction,
        NEW.question_id,
        NEW.audio_uuid,
        NEW.body,
        NEW.stanza_id,
        NEW.reaction
    )
    ON CONFLICT (person_id, id) DO UPDATE SET
        reaction = EXCLUDED.reaction;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
    IF to_regclass('chat_message') IS NOT NULL THEN
        RETURN;
    END IF;

    CREATE TRIGGER
        trigger_copy_to_chat_message
    AFTER INSERT OR UPDATE OF reaction ON
        mam_message
    FOR EACH ROW WHEN (
        pg_trigger_depth() = 0
    ) EXECUTE FUNCTION
        copy_to_chat_message();

    CREATE TABLE chat_message (
        id BIGINT NOT NULL,
        person_id INT NOT NULL
            REFERENCES person(id) ON DELETE CASCADE ON UPDATE CASCADE,
        prospect_uuid UUID NOT NULL,
        direction mam_direction NOT NULL,
        question_id SMALLINT,
        audio_uuid TEXT,
        body TEXT NOT NULL,
        stanza_id TEXT NOT NULL,
        reaction TEXT,
        PRIMARY KEY (person_id, id)
    );

    CREATE INDEX idx__chat_message__person_id__prospect_uuid__id
        ON chat_message(person_id, prospect_uuid, id);

    CREATE INDEX idx__chat_message__audio_uuid
        ON chat_message(audio_uuid)
        WHERE audio_uuid IS NOT NULL;

    CREATE TABLE chat_message_copy (
        person_id INT NOT NULL,
        remote_bare_jid TEXT NOT NULL,
        id BIGINT NOT NULL,
        finished BOOLEAN NOT NULL
    );

    INSERT INTO chat_message_copy VALUES (0, '', 0, FALSE);
END $$;
