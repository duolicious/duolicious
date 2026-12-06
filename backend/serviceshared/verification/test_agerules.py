import unittest
from unittest.mock import patch

from serviceshared.verification.agerules import (
    AGE_RULES,
    DEFAULT_AGE_RULES,
    AgeRules,
    age_rules,
)

COUNTRY = AgeRules(challenge_age=21, age_check_methods=('id',))
STATE = AgeRules(challenge_age=18, age_check_methods=('credit-card',))


@patch.dict(AGE_RULES, {'XA': COUNTRY, 'XA-ST': STATE}, clear=True)
class TestAgeRules(unittest.TestCase):
    def test_subdivision_rule_wins(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-ST'), STATE)

    def test_country_rule_covers_other_subdivisions(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-OT'), COUNTRY)
        self.assertEqual(age_rules('XA', None), COUNTRY)

    def test_default_elsewhere(self) -> None:
        self.assertEqual(age_rules('XB', 'XB-ST'), DEFAULT_AGE_RULES)
        self.assertEqual(age_rules(None, None), DEFAULT_AGE_RULES)


if __name__ == '__main__':
    unittest.main()
