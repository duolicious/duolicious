import service.api.duotypes as t
from serviceshared.database import api_tx

Q_INSERT_SATISFACTION_SURVEY = """
INSERT INTO satisfaction_survey (person_id, moment)
SELECT
    %(person_id)s,
    moment
FROM
    unnest(enum_range(NULL::satisfaction_survey_moment))
    WITH ORDINALITY AS t(moment, position)
WHERE
    moment = %(moment)s
AND
    (%(person_id)s + position) %% 4 = 0
ON CONFLICT DO NOTHING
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
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_INSERT_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            moment=req.moment,
        ))
        return tx.rowcount == 1


async def post_satisfaction_survey_answer(
    req: t.PostSatisfactionSurveyAnswer,
    s: t.SessionInfo,
) -> None:
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_ANSWER_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            moment=req.moment,
            rating=req.rating,
        ))
