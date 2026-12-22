import unittest

from pgvector import Vector

from serviceshared.matching.answervector import from_answers
from serviceshared.matching.traits import MIN_ANSWERS, trait_percentiles

# Each trait's id, and how someone at its high end answers some questions.
HIGH_ENDS = {
    'extraversion': (20, {
        47: False, 345: True, 422: False, 797: True, 1630: False, 1915: True}),
    'interventionism': (27, {203: True, 391: True}),
}


class TestTraitPercentiles(unittest.TestCase):
    def test_no_percentiles_without_enough_answers(self) -> None:
        vector = Vector(from_answers([(1, True)]))
        self.assertEqual(trait_percentiles(vector, MIN_ANSWERS - 1), {})
        self.assertEqual(
            set(trait_percentiles(vector, MIN_ANSWERS)), set(range(1, 47)))

    def test_answers_move_people_towards_the_right_end(self) -> None:
        for name, (trait_id, answers) in HIGH_ENDS.items():
            with self.subTest(name):
                high = Vector(from_answers(answers.items()))
                low = Vector(from_answers(
                    (question_id, not answer)
                    for question_id, answer in answers.items()))
                self.assertGreater(
                    trait_percentiles(high, MIN_ANSWERS)[trait_id],
                    trait_percentiles(low, MIN_ANSWERS)[trait_id] + 10)


if __name__ == '__main__':
    unittest.main()
