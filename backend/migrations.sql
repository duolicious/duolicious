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
    CREATE TYPE satisfaction_survey_moment AS ENUM (
        'mutual conversation',
        'intro reply',
        'club invite',
        'relationship',
        'qa answers',
        'verification',
        'gold purchase',
        'app open'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS satisfaction_survey (
    person_id INT REFERENCES person(id) ON DELETE SET NULL ON UPDATE CASCADE,
    moment satisfaction_survey_moment NOT NULL,
    shown_at TIMESTAMP NOT NULL DEFAULT NOW(),
    rating SMALLINT CHECK (rating BETWEEN 1 AND 5),
    answered_at TIMESTAMP,

    UNIQUE (person_id, moment),

    EXCLUDE USING gist (
        person_id WITH =,
        tsrange(shown_at, shown_at + INTERVAL '14 days') WITH &&
    )
);
