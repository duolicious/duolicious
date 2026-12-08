import service.api.duotypes as t
from serviceshared.database import api_tx, row_int

Q_INSERT_SATISFACTION_SURVEY = """
INSERT INTO satisfaction_survey (person_id, moment)
SELECT
    %(person_id)s,
    %(moment)s
WHERE
    random() < 0.25
AND
    NOT EXISTS (
        SELECT
            1
        FROM
            satisfaction_survey
        WHERE
            person_id = %(person_id)s
        AND
            shown_at > NOW() - INTERVAL '14 days'
    )
ON CONFLICT (person_id, moment) DO NOTHING
RETURNING
    id
"""

Q_ANSWER_SATISFACTION_SURVEY = """
UPDATE
    satisfaction_survey
SET
    rating = %(rating)s,
    answered_at = NOW()
WHERE
    id = %(survey_id)s
AND
    person_id = %(person_id)s
AND
    answered_at IS NULL
"""


async def post_satisfaction_survey(
    req: t.PostSatisfactionSurvey,
    s: t.SessionInfo,
) -> dict[str, int] | None:
    async with api_tx() as tx:
        await tx.execute(Q_INSERT_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            moment=req.moment,
        ))
        row = await tx.fetchone()

    return dict(id=row_int(row, 'id')) if row else None


async def post_satisfaction_survey_answer(
    survey_id: int,
    req: t.PostSatisfactionSurveyAnswer,
    s: t.SessionInfo,
) -> None:
    async with api_tx() as tx:
        await tx.execute(Q_ANSWER_SATISFACTION_SURVEY, dict(
            survey_id=survey_id,
            person_id=s.person_id,
            rating=req.rating,
        ))
