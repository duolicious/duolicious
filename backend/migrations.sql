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

CREATE TABLE IF NOT EXISTS experiment_exposure (
    web_visitor_id UUID NOT NULL,
    experiment TEXT NOT NULL,
    variant TEXT NOT NULL,
    ip_address inet,
    exposed_at TIMESTAMP NOT NULL DEFAULT NOW(),

    PRIMARY KEY (web_visitor_id, experiment)
);

CREATE TABLE IF NOT EXISTS web_visitor_sign_up (
    web_visitor_id UUID PRIMARY KEY,
    signed_up_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- One row each time someone goes from no gold to gold through the web
-- paywall (PayPal). Keeps only what paywall experiments need: nothing here
-- identifies the person.
CREATE TABLE IF NOT EXISTS gold_sign_up (
    -- 6 + person.id % 3, where person.id % 3 is the arm armOf picks in
    -- point-of-sale-arms.tsx. 0 to 5 are the arms of an earlier trial.
    paywall_arm SMALLINT NOT NULL
);

DO $$ BEGIN
    CREATE TYPE report_source AS ENUM (
        'member report',
        'profile reporter',
        'chat model',
        'high-risk model'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE violation AS ENUM (
        'underage',
        'fake',
        'asking for money',
        'offering money'
    );
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS marked_safe (
    person_id INT NOT NULL REFERENCES person(id) ON DELETE CASCADE ON UPDATE CASCADE,
    source report_source NOT NULL,
    violation violation NOT NULL,

    PRIMARY KEY (person_id, source, violation)
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'banned_person_admin_token'::regclass
        AND attname = 'violations'
        AND NOT attisdropped
    ) THEN
        ALTER TABLE banned_person_admin_token
            ADD COLUMN source report_source,
            ADD COLUMN violations violation[] NOT NULL DEFAULT '{}';
    END IF;
END $$;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'person'::regclass
        AND attname = 'marked_safe_at'
        AND NOT attisdropped
    ) THEN
        ALTER TABLE person DROP COLUMN marked_safe_at;
    END IF;
END $$;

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
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    person_id INT NOT NULL REFERENCES person(id) ON DELETE CASCADE ON UPDATE CASCADE,
    moment satisfaction_survey_moment NOT NULL,
    shown_at TIMESTAMP NOT NULL DEFAULT NOW(),
    rating SMALLINT CHECK (rating BETWEEN 1 AND 5),
    answered_at TIMESTAMP,

    UNIQUE (person_id, moment)
);
