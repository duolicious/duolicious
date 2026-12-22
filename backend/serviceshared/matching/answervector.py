import os
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import lru_cache

import numpy
import numpy.typing as npt
from pgvector import Vector

from serviceshared.database.triggers import Capture, CapturedChange, Watch
from serviceshared.database.tx import Tx

IntArray = npt.NDArray[numpy.int64]
FloatArray = npt.NDArray[numpy.float64]

_ARTIFACT = os.path.join(os.path.dirname(__file__), 'answer_vector.npz')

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
    answer_vector_sum = %(answer_vector_sum)s,
    count_answers     = %(count_answers)s
WHERE
    id = %(person_id)s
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


def answer_count_weight(count_answers: int) -> float:
    ll = lambda x: numpy.log(numpy.log(x + 1) + 1)
    return float(numpy.clip(ll(count_answers) / ll(250), 0, 1))


def _zero() -> IntArray:
    return numpy.zeros(len(_weights().bias), dtype=numpy.int64)


def given(question_id: int, answer: bool | None) -> IntArray:
    weights = _weights()
    row = weights.row.get(question_id)
    if row is None or answer is None:
        return _zero()
    return (weights.given_yes if answer else weights.given_no)[row]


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


def from_answers(answers: Iterable[tuple[int, bool | None]]) -> FloatArray:
    total = _zero()
    count_answers = 0
    for question_id, answer in answers:
        total = total + given(question_id, answer)
        count_answers += answer is not None
    return answer_vector(total, count_answers)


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
        total = numpy.array(person['answer_vector_sum'], dtype=numpy.int64)
        count_answers = person['count_answers']
        for change in changes:
            total = (
                total
                + given(change.key, change.new)
                - given(change.key, change.old))
            count_answers += (
                (change.new is not None) - (change.old is not None))

        await tx.execute(Q_SET, dict(
            person_id=person_id,
            answer_vector=Vector(answer_vector(total, count_answers)),
            answer_vector_sum=total.tolist(),
            count_answers=count_answers,
        ))


MODEL = _AnswerVectorModel()
