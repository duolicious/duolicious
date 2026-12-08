import service.api.duotypes as t
from serviceshared.database import api_tx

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
"""

Q_ANSWER_SATISFACTION_SURVEY = """
UPDATE
    satisfaction_survey
SET
    rating = %(rating)s,
    answered_at = NOW()
WHERE
    person_id = %(person_id)s
AND
    moment = %(moment)s
AND
    answered_at IS NULL
"""


async def post_satisfaction_survey(
    req: t.PostSatisfactionSurvey,
    s: t.SessionInfo,
) -> bool:
    async with api_tx() as tx:
        await tx.execute(Q_INSERT_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            moment=req.moment,
        ))
        return tx.rowcount == 1


async def post_satisfaction_survey_answer(
    req: t.PostSatisfactionSurveyAnswer,
    s: t.SessionInfo,
) -> None:
    async with api_tx() as tx:
        await tx.execute(Q_ANSWER_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            moment=req.moment,
            rating=req.rating,
        ))
