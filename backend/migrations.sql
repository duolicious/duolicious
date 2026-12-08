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
    IF EXISTS (
        SELECT 1
        FROM pg_attribute
        WHERE attrelid = 'verification_job'::regclass
        AND attname = 'liveness_confidence'
        AND NOT attisdropped
    ) THEN
        RETURN;
    END IF;

    ALTER TABLE verification_job ADD COLUMN liveness_confidence REAL;
END $$;

ALTER TYPE verification_job_status ADD VALUE IF NOT EXISTS 'age-check';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_attribute
        WHERE attrelid = 'verification_job'::regclass
        AND attname = 'age_checked'
        AND NOT attisdropped
    ) THEN
        RETURN;
    END IF;

    ALTER TABLE verification_job
        ADD COLUMN kid_verification_id TEXT,
        ADD COLUMN age_checked BOOLEAN NOT NULL DEFAULT FALSE;
END $$;
