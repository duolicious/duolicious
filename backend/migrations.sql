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
    fill_inbox_ids()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.person_uuid IS NULL THEN
        NEW.person_uuid := NEW.luser::UUID;
        NEW.prospect_uuid := split_part(NEW.remote_bare_jid, '@', 1)::UUID;
    ELSE
        NEW.luser := NEW.person_uuid;
        NEW.remote_bare_jid := NEW.prospect_uuid || '@duolicious.app';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trigger_fill_inbox_ids'
    ) THEN
        RETURN;
    END IF;

    ALTER TABLE inbox
        ADD COLUMN person_uuid UUID,
        ADD COLUMN prospect_uuid UUID;

    CREATE OR REPLACE TRIGGER
        trigger_fill_inbox_ids
    BEFORE INSERT ON
        inbox
    FOR EACH ROW EXECUTE FUNCTION
        fill_inbox_ids();
END $$;
