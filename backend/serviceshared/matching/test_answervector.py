import random
import unittest
from collections.abc import Iterable

import numpy

from serviceshared.matching.answervector import (
    IntArray,
    answer_vector,
    from_answers,
    given,
)
from serviceshared.matching.personality import answer_count_weight


def accumulate(answers: Iterable[tuple[int, bool | None]]) -> IntArray:
    return sum(
        (given(question_id, answer) for question_id, answer in answers),
        start=numpy.zeros(64, dtype=numpy.int64))


class TestAnswerVector(unittest.TestCase):
    def test_folding_changes_matches_accumulating_every_answer(self) -> None:
        rng = random.Random(0)
        answers: dict[int, bool | None] = {}
        total = accumulate([])

        for _ in range(5000):
            question_id = rng.randint(1, 2010)
            old = answers.get(question_id)
            new = rng.choice([True, False, None])
            answers[question_id] = new
            total = total + given(question_id, new) - given(question_id, old)

        numpy.testing.assert_array_equal(total, accumulate(answers.items()))

    def test_no_answers_matches_everyone_at_fifty_percent(self) -> None:
        numpy.testing.assert_array_equal(
            answer_vector(accumulate([]), 0), numpy.zeros(64))

    def test_length_grows_with_answer_count_until_250(self) -> None:
        total = accumulate([(1, True), (2, False)])
        for count_answers, length in [
            (2, answer_count_weight(2)),
            (250, 1.0),
            (1000, 1.0),
        ]:
            self.assertAlmostEqual(
                float(numpy.linalg.norm(answer_vector(total, count_answers))),
                length)
        self.assertLess(answer_count_weight(2), answer_count_weight(100))
        self.assertLess(answer_count_weight(100), 1.0)

    def test_skips_and_unknown_questions_contribute_nothing(self) -> None:
        numpy.testing.assert_array_equal(
            accumulate([(1, None), (99999, True)]), accumulate([]))

    def test_from_answers_counts_answers_but_not_skips(self) -> None:
        answers = [(1, True), (2, False), (3, None)]
        numpy.testing.assert_array_equal(
            from_answers(answers), answer_vector(accumulate(answers), 2))


if __name__ == '__main__':
    unittest.main()
