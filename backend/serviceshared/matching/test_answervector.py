import random
import unittest

import numpy

from serviceshared.matching.answervector import (
    accumulate,
    answer_vector,
    given,
)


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
            answer_vector(accumulate([])), numpy.zeros(64))

    def test_answers_give_a_unit_vector(self) -> None:
        vector = answer_vector(accumulate([(1, True), (2, False)]))
        self.assertAlmostEqual(float(numpy.linalg.norm(vector)), 1.0)

    def test_skips_and_unknown_questions_contribute_nothing(self) -> None:
        numpy.testing.assert_array_equal(
            accumulate([(1, None), (99999, True)]), accumulate([]))


if __name__ == '__main__':
    unittest.main()
