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
        SELECT 1 FROM pg_attribute
        WHERE attrelid = 'person'::regclass
        AND attname = 'personality'
        AND NOT attisdropped
    ) THEN
        ALTER TABLE person
            DROP COLUMN personality,
            DROP COLUMN presence_score,
            DROP COLUMN absence_score,
            DROP COLUMN IF EXISTS answer_vector_trial;

        ALTER TABLE question
            DROP COLUMN presence_given_yes,
            DROP COLUMN presence_given_no,
            DROP COLUMN absence_given_yes,
            DROP COLUMN absence_given_no;
    END IF;
END $$;

DROP FUNCTION IF EXISTS
    trait_ratio(INT[], INT[], INT),
    match_percentage(FLOAT, VECTOR, VECTOR, VECTOR, VECTOR),
    unrounded_match_percentage(FLOAT, VECTOR, VECTOR, VECTOR, VECTOR),
    answer_vector_weight(BOOLEAN);

DROP TABLE IF EXISTS answer_vector_blend;
