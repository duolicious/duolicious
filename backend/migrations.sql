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

DO $$ BEGIN
    IF
        to_regclass('mam_message') IS NULL
    OR
        to_regtype('message_direction') IS NOT NULL
    THEN
        RETURN;
    END IF;

    IF NOT (SELECT finished FROM chat_message_copy) THEN
        RAISE 'chat_message is missing messages until the cron job copies them';
    END IF;

    CREATE DOMAIN message_direction AS mam_direction;

    CREATE FUNCTION
        copy_to_mam_message()
    RETURNS TRIGGER AS $function$
    BEGIN
        INSERT INTO mam_message (
            id,
            from_jid,
            remote_bare_jid,
            direction,
            person_id,
            audio_uuid,
            body,
            stanza_id,
            reaction,
            question_id
        )
        VALUES (
            NEW.id,
            '',
            NEW.prospect_uuid,
            NEW.direction,
            NEW.person_id,
            NEW.audio_uuid,
            NEW.body,
            NEW.stanza_id,
            NEW.reaction,
            NEW.question_id
        )
        ON CONFLICT (person_id, id) DO UPDATE SET
            reaction = EXCLUDED.reaction;

        RETURN NULL;
    END;
    $function$ LANGUAGE plpgsql;

    CREATE TRIGGER
        trigger_copy_to_mam_message
    AFTER INSERT OR UPDATE OF reaction ON
        chat_message
    FOR EACH ROW WHEN (
        pg_trigger_depth() = 0
    ) EXECUTE FUNCTION
        copy_to_mam_message();
END $$;
