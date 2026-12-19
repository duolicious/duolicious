import unittest

from serviceshared.verification.facecheck import (
    age_decision,
    is_verified_age,
    is_verified_gender,
)


class TestIsVerifiedAge(unittest.TestCase):
    def test_claimed_age_within_widened_range(self) -> None:
        self.assertTrue(is_verified_age(26, low=24, high=30))
        self.assertTrue(is_verified_age(33, low=24, high=30))
        self.assertTrue(is_verified_age(37, low=24, high=30))
        self.assertTrue(is_verified_age(30, low=36, high=44))
        self.assertTrue(is_verified_age(27, low=36, high=44))

    def test_claimed_age_outside_widened_range(self) -> None:
        self.assertFalse(is_verified_age(38, low=24, high=30))
        self.assertFalse(is_verified_age(26, low=36, high=44))


class TestAgeDecision(unittest.TestCase):
    def test_looks_younger_than_the_challenge_age(self) -> None:
        self.assertEqual(age_decision(13, 19, False, False, 21), 'age-check')
        self.assertEqual(age_decision(16, 24, False, False, 21), 'age-check')
        self.assertEqual(age_decision(18, 24, False, False, 21), 'adult')
        self.assertEqual(age_decision(13, 19, False, False, 18), 'age-check')
        self.assertEqual(age_decision(15, 21, False, False, 18), 'adult')

    def test_age_verification_required(self) -> None:
        self.assertEqual(age_decision(30, 40, False, True, 18), 'age-check')
        self.assertEqual(age_decision(13, 19, False, True, 21), 'age-check')

    def test_age_verified(self) -> None:
        self.assertEqual(age_decision(13, 19, True, False, 21), 'adult')
        self.assertEqual(age_decision(13, 19, True, False, 18), 'adult')
        self.assertEqual(age_decision(13, 19, True, True, 21), 'adult')


class TestIsVerifiedGender(unittest.TestCase):
    def test_man_and_woman_must_match(self) -> None:
        self.assertTrue(is_verified_gender('Man', 'Male'))
        self.assertTrue(is_verified_gender('Woman', 'Female'))
        self.assertFalse(is_verified_gender('Man', 'Female'))
        self.assertFalse(is_verified_gender('Woman', 'Male'))

    def test_other_genders_are_accepted(self) -> None:
        for gender in ['Non-binary', 'Trans woman', 'Trans man', 'Other']:
            self.assertTrue(is_verified_gender(gender, 'Male'))
            self.assertTrue(is_verified_gender(gender, 'Female'))


if __name__ == '__main__':
    unittest.main()
