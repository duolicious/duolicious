from typing import get_args
import service.api.duotypes as t
from serviceshared.database import api_tx

MOMENTS = get_args(t.SatisfactionSurveyMoment)

DAYS_SINCE_SIGN_UP: dict[t.SatisfactionSurveyMoment, tuple[int, int]] = {
    'new member mutual conversation': (0, 49),
    'new member app open': (2, 14),
}

Q_INSERT_SATISFACTION_SURVEY = """
INSERT INTO satisfaction_survey (person_id, moment)
SELECT
    id,
    %(moment)s::satisfaction_survey_moment
FROM
    person
WHERE
    id = %(person_id)s
AND
    (id + %(position)s) %% %(num_moments)s = 0
AND
    sign_up_time <= NOW() - %(min_days)s * INTERVAL '1 day'
AND
    sign_up_time > NOW() - %(max_days)s * INTERVAL '1 day'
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
    answered_at IS NULL
"""


async def post_satisfaction_survey(
    req: t.PostSatisfactionSurvey,
    s: t.SessionInfo,
) -> bool:
    min_days, max_days = DAYS_SINCE_SIGN_UP.get(req.moment, (0, 100_000))

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_INSERT_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            moment=req.moment,
            position=MOMENTS.index(req.moment),
            num_moments=len(MOMENTS),
            min_days=min_days,
            max_days=max_days,
        ))
        return tx.rowcount == 1


async def post_satisfaction_survey_answer(
    req: t.PostSatisfactionSurveyAnswer,
    s: t.SessionInfo,
) -> None:
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_ANSWER_SATISFACTION_SURVEY, dict(
            person_id=s.person_id,
            rating=req.rating,
        ))
