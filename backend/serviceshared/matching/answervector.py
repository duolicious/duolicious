import logging
import os
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache

import numpy
import numpy.typing as npt
from pgvector import Vector

from serviceshared.database import api_tx
from serviceshared.database.triggers import Capture, CapturedChange, Watch
from serviceshared.database.tx import Tx
from serviceshared.matching.personality import answer_count_weight

logger = logging.getLogger(__name__)

IntArray = npt.NDArray[numpy.int64]
FloatArray = npt.NDArray[numpy.float64]

_ARTIFACT = os.path.join(os.path.dirname(__file__), 'answer_vector.npz')

_BACKFILL_BATCH = 1000

Q_ANSWERS = """
SELECT
    person_id,
    question_id,
    answer
FROM
    answer
WHERE
    person_id = ANY(%(person_ids)s)
AND
    answer IS NOT NULL
"""

Q_GET_SUM = """
SELECT
    answer_vector_sum,
    count_answers
FROM
    person
WHERE
    id = %(person_id)s
"""

Q_SET = """
UPDATE person
SET
    answer_vector     = %(answer_vector)s,
    answer_vector_sum = %(answer_vector_sum)s
WHERE
    id = %(person_id)s
"""

Q_BACKFILL_BATCH = """
SELECT
    id,
    count_answers
FROM
    person
WHERE
    answer_vector_sum IS NULL
AND
    id > %(after_id)s
ORDER BY
    id
LIMIT
    %(limit)s
FOR NO KEY UPDATE SKIP LOCKED
"""


@dataclass(frozen=True)
class _Weights:
    row: dict[int, int]
    given_yes: IntArray
    given_no: IntArray
    bias: FloatArray
    quantum: float


@lru_cache(maxsize=1)
def _weights() -> _Weights:
    with numpy.load(_ARTIFACT, allow_pickle=False) as artifact:
        return _Weights(
            row={
                int(question_id): i
                for i, question_id in enumerate(artifact['question_id'])},
            given_yes=artifact['given_yes'].astype(numpy.int64),
            given_no=artifact['given_no'].astype(numpy.int64),
            bias=artifact['bias'].astype(numpy.float64),
            quantum=float(artifact['quantum']),
        )


def _zero() -> IntArray:
    return numpy.zeros(len(_weights().bias), dtype=numpy.int64)


def given(question_id: int, answer: bool | None) -> IntArray:
    weights = _weights()
    row = weights.row.get(question_id)
    if row is None or answer is None:
        return _zero()
    return (weights.given_yes if answer else weights.given_no)[row]


def accumulate(answers: Iterable[tuple[int, bool | None]]) -> IntArray:
    total = _zero()
    for question_id, answer in answers:
        total = total + given(question_id, answer)
    return total


def answer_vector(
    total: Sequence[int] | IntArray,
    count_answers: int,
) -> FloatArray:
    weights = _weights()
    s = numpy.array(total, dtype=numpy.float64) * weights.quantum
    length = numpy.linalg.norm(s)
    if length == 0:
        return numpy.zeros(len(weights.bias))
    e = s / length + weights.bias
    return e / numpy.linalg.norm(e) * answer_count_weight(count_answers)


def _row(
    person_id: int,
    total: IntArray,
    count_answers: int,
) -> dict[str, object]:
    return dict(
        person_id=person_id,
        answer_vector=Vector(answer_vector(total, count_answers)),
        answer_vector_sum=total.tolist(),
    )


class _AnswerVectorModel:
    name = 'answer_vector'
    subject_column = 'person_id'
    watched: Sequence[Watch] = (
        Watch(
            table='answer',
            update_columns=frozenset({'answer'}),
            inserts=True,
            deletes=True,
            capture=Capture(key_column='question_id', value_column='answer'),
        ),
    )

    async def fire(
        self,
        tx: Tx,
        person_id: int,
        changes: Sequence[CapturedChange],
    ) -> None:
        if not changes:
            return

        person = await tx.require_one(Q_GET_SUM, dict(person_id=person_id))
        stored = person['answer_vector_sum']

        if stored is None:
            await tx.execute(Q_ANSWERS, dict(person_ids=[person_id]))
            total = accumulate(
                (row['question_id'], row['answer'])
                for row in await tx.fetchall())
        else:
            total = numpy.array(stored, dtype=numpy.int64)
            for change in changes:
                total = (
                    total
                    + given(change.key, change.new)
                    - given(change.key, change.old))

        await tx.execute(
            Q_SET, _row(person_id, total, person['count_answers']))


MODEL = _AnswerVectorModel()


async def backfill() -> None:
    after_id = 0
    filled = 0
    while True:
        async with api_tx('READ COMMITTED') as tx:
            await tx.execute(
                Q_BACKFILL_BATCH,
                dict(after_id=after_id, limit=_BACKFILL_BATCH))
            count_answers = {
                row['id']: row['count_answers'] for row in await tx.fetchall()}
            person_ids = list(count_answers)
            if not person_ids:
                break

            await tx.execute(Q_ANSWERS, dict(person_ids=person_ids))
            totals = {person_id: _zero() for person_id in person_ids}
            for row in await tx.fetchall():
                totals[row['person_id']] = (
                    totals[row['person_id']]
                    + given(row['question_id'], row['answer']))

            await tx.executemany(
                Q_SET,
                [
                    _row(person_id, total, count_answers[person_id])
                    for person_id, total in totals.items()
                ])

        after_id = person_ids[-1]
        filled += len(person_ids)

    if filled:
        logger.info(f'Built the answer vectors of {filled} people')
