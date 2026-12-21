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

ALTER TABLE person
    ADD COLUMN IF NOT EXISTS answer_vector_trial BOOLEAN NOT NULL
        DEFAULT FALSE;

CREATE OR REPLACE FUNCTION match_percentage(
    answer_vector_trial BOOLEAN,
    personality_1 VECTOR,
    personality_2 VECTOR,
    answer_vector_1 VECTOR,
    answer_vector_2 VECTOR
)
RETURNS SMALLINT AS $$
    SELECT CLAMP(
        0,
        99,
        100 * (1 + CASE
            WHEN NOT answer_vector_trial
            THEN -(personality_1 <#> personality_2)
            WHEN answer_vector_1 <#> answer_vector_2 > 0
            THEN LEAST(
                -0.64 * (answer_vector_1 <#> answer_vector_2),
                tanh(0.23 - 1.39 * (answer_vector_1 <#> answer_vector_2))
            )
            ELSE LEAST(
                -3.37 * (answer_vector_1 <#> answer_vector_2),
                tanh(0.14 - 2.76 * (answer_vector_1 <#> answer_vector_2))
            )
        END) / 2
    )::SMALLINT;
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;
