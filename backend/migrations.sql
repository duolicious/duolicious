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

DROP FUNCTION IF EXISTS
    match_percentage(BOOLEAN, VECTOR, VECTOR, VECTOR, VECTOR);

CREATE OR REPLACE FUNCTION match_percentage(
    answer_vector_1 VECTOR,
    answer_vector_2 VECTOR
)
RETURNS SMALLINT AS $$
    SELECT CLAMP(0, 99, 50 * (1 + CASE
        WHEN answer_vector_1 <#> answer_vector_2 > 0
        THEN LEAST(
            -0.64 * (answer_vector_1 <#> answer_vector_2),
            tanh(0.23 - 1.39 * (answer_vector_1 <#> answer_vector_2))
        )
        ELSE LEAST(
            -3.37 * (answer_vector_1 <#> answer_vector_2),
            tanh(0.14 - 2.76 * (answer_vector_1 <#> answer_vector_2))
        )
    END))::SMALLINT;
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

UPDATE trait
SET description = neutral.description
FROM (VALUES
    (
        'Anxious Attachment',
        'Measures how much closeness and reassurance a person looks for in relationships. People who score low on both this and Avoidant Attachment are often described as “securely” attached.'
    ),
    (
        'Avoidant Attachment',
        'Measures how much space and self-reliance a person likes to keep in relationships. People who score low on both this and Anxious Attachment are often described as “securely” attached.'
    ),
    (
        'Equanimity',
        'Measures how a person reacts under pressure. High scorers tend to stay calm, while low scorers may feel and show their emotions more strongly.'
    ),
    (
        'Equity/Meritocracy',
        'Measures whether a person thinks opportunities and resources should be shared out more by people’s needs and circumstances (Equity) or by their abilities and achievements (Meritocracy).'
    ),
    (
        'Honesty',
        'Measures how openly a person says what’s on their mind. High scorers tend to be frank even when it’s awkward, while low scorers may be more tactful or private.'
    ),
    (
        'Humility',
        'Measures how a person sees their own abilities and successes. High scorers tend to play them down and credit others, while low scorers may be more comfortable taking the credit.'
    ),
    (
        'Independence',
        'Measures how a person makes decisions and handles problems. High scorers tend to rely on themselves, while low scorers may prefer to involve people they trust.'
    ),
    (
        'Libertarianism/Authoritarianism',
        'Measures a person’s preference for a smaller government that leaves more decisions to individuals versus a stronger government that does more to keep order.'
    ),
    (
        'Loyalty',
        'Measures how strongly a person holds to their commitments. High scorers tend to stick with people and promises, while low scorers may be readier to move on when circumstances change.'
    ),
    (
        'Maturity',
        'Measures how a person approaches responsibility and serious subjects. High scorers tend to think ahead and tackle difficult topics head-on, while low scorers may be more carefree. It isn’t about age.'
    ),
    (
        'Patience',
        'Measures how a person feels about waiting and slow progress. High scorers tend to take delays in their stride, while low scorers may like things to move quickly.'
    ),
    (
        'Self-acceptance',
        'Measures how comfortable a person is with who they are now. High scorers tend to accept themselves as they are, while low scorers may be more focused on what they’d like to change.'
    ),
    (
        'Wholesomeness',
        'Measures a person’s taste for innocence and simple pleasures. High scorers tend to enjoy gentle, sweet things, while low scorers may have an edgier or darker sense of humor.'
    )
) AS neutral (name, description)
WHERE trait.name = neutral.name
AND trait.description != neutral.description;
