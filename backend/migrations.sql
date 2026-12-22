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

CREATE TABLE IF NOT EXISTS answer_vector_blend AS
    SELECT now() AS started_at;

CREATE OR REPLACE FUNCTION answer_vector_weight(answer_vector_trial BOOLEAN)
RETURNS FLOAT AS $$
    SELECT CASE
        WHEN answer_vector_trial
        THEN 1
        ELSE LEAST(1, EXTRACT(EPOCH FROM now() - started_at) / 604800)
    END
    FROM answer_vector_blend;
$$ LANGUAGE sql STABLE PARALLEL SAFE;

CREATE OR REPLACE FUNCTION unrounded_match_percentage(
    answer_vector_weight FLOAT,
    personality_1 VECTOR,
    personality_2 VECTOR,
    answer_vector_1 VECTOR,
    answer_vector_2 VECTOR
)
RETURNS FLOAT AS $$
    SELECT 50 * (
        1
        - (1 - answer_vector_weight) * (personality_1 <#> personality_2)
        + answer_vector_weight * CASE
            WHEN answer_vector_1 <#> answer_vector_2 > 0
            THEN LEAST(
                -0.64 * (answer_vector_1 <#> answer_vector_2),
                tanh(0.23 - 1.39 * (answer_vector_1 <#> answer_vector_2))
            )
            ELSE LEAST(
                -3.37 * (answer_vector_1 <#> answer_vector_2),
                tanh(0.14 - 2.76 * (answer_vector_1 <#> answer_vector_2))
            )
        END
    );
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

CREATE OR REPLACE FUNCTION match_percentage(
    answer_vector_weight FLOAT,
    personality_1 VECTOR,
    personality_2 VECTOR,
    answer_vector_1 VECTOR,
    answer_vector_2 VECTOR
)
RETURNS SMALLINT AS $$
    SELECT CLAMP(0, 99, unrounded_match_percentage(
        answer_vector_weight,
        personality_1,
        personality_2,
        answer_vector_1,
        answer_vector_2
    ))::SMALLINT;
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

UPDATE trait
SET description = 'Measures a person''s preference for a non-interventionist foreign policy that emphasizes diplomacy and trade versus an active one with military and diplomatic interventions.'
WHERE name = 'Non-interventionism/Interventionism'
AND description != 'Measures a person''s preference for a non-interventionist foreign policy that emphasizes diplomacy and trade versus an active one with military and diplomatic interventions.';

UPDATE trait
SET description = 'Measures a person''s preference for a system that prioritizes fairness and equal opportunities for everyone versus a system that rewards individuals based on their abilities and achievements.'
WHERE name = 'Equity/Meritocracy'
AND description != 'Measures a person''s preference for a system that prioritizes fairness and equal opportunities for everyone versus a system that rewards individuals based on their abilities and achievements.';
