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

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_attribute
        WHERE attrelid = 'location'::regclass
        AND attname = 'country_code'
        AND NOT attisdropped
    ) THEN
        RETURN;
    END IF;

    ALTER TABLE location
        ADD COLUMN country_code TEXT,
        ADD COLUMN subdivision_code TEXT;
END $$;

DO $$
DECLARE
    reserved TEXT[] := ARRAY[
        'duolicious', 'liveness', 'faq', 'consumer-health-data', 'spotify'];
    holder RECORD;
    candidate TEXT;
BEGIN
    FOR holder IN
        SELECT id, NULL::TEXT AS email, url_slug
        FROM person
        WHERE url_slug = ANY(reserved)
        UNION ALL
        SELECT NULL, email, url_slug
        FROM onboardee
        WHERE url_slug = ANY(reserved)
    LOOP
        LOOP
            candidate := holder.url_slug || floor(random() * 1000000)::INT;
            EXIT WHEN
                NOT EXISTS (SELECT 1 FROM person WHERE url_slug = candidate)
                AND NOT EXISTS (SELECT 1 FROM onboardee WHERE url_slug = candidate);
        END LOOP;

        UPDATE person SET url_slug = candidate WHERE id = holder.id;
        UPDATE onboardee SET url_slug = candidate WHERE email = holder.email;
    END LOOP;
END $$;
