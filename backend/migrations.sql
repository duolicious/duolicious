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

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'person'::regclass
        AND attname = 'automod_required_verification_level_id'
        AND NOT attisdropped
    ) THEN
        ALTER TABLE person
            ADD COLUMN automod_required_verification_level_id SMALLINT NOT NULL DEFAULT 1,
            ADD COLUMN age_verification_required_at TIMESTAMP,
            ADD COLUMN age_verified_at TIMESTAMP,
            ADD CONSTRAINT person_automod_required_verification_level_id_fkey
                FOREIGN KEY (automod_required_verification_level_id)
                REFERENCES verification_level(id) NOT VALID;
    END IF;
END $$;
