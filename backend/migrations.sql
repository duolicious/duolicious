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
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'inbox'
        AND column_name = 'luser'
    ) THEN
        RETURN;
    END IF;

    DROP TRIGGER trigger_fill_inbox_ids ON inbox;

    ALTER TABLE inbox
        DROP COLUMN luser,
        DROP COLUMN remote_bare_jid;

    ALTER TABLE inbox
        ADD CONSTRAINT inbox_pkey
        PRIMARY KEY USING INDEX idx__inbox__person_uuid__prospect_uuid;
END $$;

DROP FUNCTION IF EXISTS fill_inbox_ids();
DROP FUNCTION IF EXISTS uuid_or_null(text);
