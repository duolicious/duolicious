import os
from serviceshared.database import api_tx
import service.api.duotypes as t
import service.api.responsetypes as r
from typing import List
import json

_categorised_question_json_file = os.path.join(
        os.path.dirname(__file__), '..', '..', '..',
        'questions', 'questions-categorised.txt')

_questions_text_file = os.path.join(
        os.path.dirname(__file__), '..', '..', '..',
        'questions', 'questions.txt')

Q_GET_NEXT_QUESTIONS = """
SELECT
    question.id,
    question.question,
    question.topic,
    question.count_yes,
    question.count_no
FROM
    question
LEFT JOIN
    answer
ON
    answer.question_id = question.id
AND
    answer.person_id = %(person_id)s
WHERE
    answer.question_id IS NULL
ORDER BY
    CASE
        WHEN question.id <= 10
        THEN LPAD(question.id::text, 5, '0')
        ELSE MD5 (question.id::text || ' ' || %(person_id)s::text)
    END
LIMIT
    %(n)s
OFFSET
    %(o)s;
"""

Q_GET_PUBLIC_NEXT_QUESTIONS = """
SELECT
    question.id,
    question.question,
    question.topic,
    question.count_yes,
    question.count_no
FROM
    question
ORDER BY
    question.id
LIMIT
    %(n)s
OFFSET
    %(o)s;
"""

Q_GET_SEARCH_FILTER_QUESTIONS = """
SELECT
    id AS question_id,
    question,
    topic,
    answer,
    COALESCE(accept_unanswered, TRUE) AS accept_unanswered
FROM
    question
LEFT JOIN
    search_preference_answer
ON
    question.id = question_id
AND
    person_id = %(person_id)s
ORDER BY question <-> %(q)s
LIMIT %(n)s
OFFSET %(o)s
"""

async def init_db() -> None:
    with open(_categorised_question_json_file) as f:
        categorised_questions = json.load(f)

    with open(_questions_text_file) as f:
        question_to_index = {l.strip(): i for i, l in enumerate(f.readlines())}

    categorised_questions["categorised"].sort(
        key=lambda q: question_to_index[q["question"]])

    async with api_tx() as tx:
        if (await tx.require_one('SELECT COUNT(*) FROM question'))['count'] == 0:
            await tx.executemany(
                """
                INSERT INTO question (
                    question,
                    topic
                ) VALUES (
                    %(question)s,
                    %(topic)s
                )
                """,
                [
                    dict(
                        question=question["question"],
                        topic=question["category"].capitalize(),
                    )
                    for question in categorised_questions["categorised"]
                ]
            )

async def get_next_questions(
    s: t.SessionInfo,
    n: int,
    o: int,
) -> list[r.Question]:
    params = dict(
        person_id=s.person_id,
        n=n,
        o=o,
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_GET_NEXT_QUESTIONS, params)
        return [r.Question(**row) for row in await row_tx.fetchall()]

async def get_public_next_questions(n: int, o: int) -> list[r.Question]:
    params = dict(
        n=n,
        o=o,
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_GET_PUBLIC_NEXT_QUESTIONS, params)
        return [r.Question(**row) for row in await row_tx.fetchall()]

async def get_search_filter_questions(
    s: t.SessionInfo,
    q: str,
    n: int,
    o: int,
) -> list[r.SearchFilterQuestion]:
    params = dict(
        person_id=s.person_id,
        q=q,
        n=n,
        o=o,
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_GET_SEARCH_FILTER_QUESTIONS, params)
        return [
            r.SearchFilterQuestion(**row)
            for row in await row_tx.fetchall()]
