import unittest

from serviceshared.verification.facecheck import (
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

    def test_range_centred_below_18(self) -> None:
        self.assertFalse(is_verified_age(18, low=13, high=19))
        self.assertFalse(is_verified_age(18, low=13, high=21))
        self.assertTrue(is_verified_age(18, low=15, high=21))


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
