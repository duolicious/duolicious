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
    IF to_regclass('mam_message') IS NULL THEN
        RETURN;
    END IF;

    IF NOT (SELECT finished FROM chat_message_copy) THEN
        RAISE 'chat_message is missing messages until the cron job copies them';
    END IF;

    LOCK TABLE chat_message, mam_message, person
        IN SHARE UPDATE EXCLUSIVE MODE;

    SET LOCAL lock_timeout = '500ms';

    DROP TRIGGER trigger_copy_to_mam_message ON chat_message;

    DROP TABLE mam_message, chat_message_copy;

    DROP FUNCTION copy_to_mam_message(), copy_to_chat_message();

    DROP DOMAIN message_direction;

    ALTER TYPE mam_direction RENAME TO message_direction;
END $$;
