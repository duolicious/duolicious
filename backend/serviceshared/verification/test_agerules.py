import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pydantic import ValidationError

import serviceshared.verification.agerules as agerules
from serviceshared.verification.agerules import (
    AGE_RULES,
    AgeRules,
    age_check_methods,
    age_rules,
    challenge_age,
    load_age_rules,
)

HEADER = 'code,challenge_age,age_check_methods,in_force_from,source\n'


def rule(code: str, in_force_from: str = '2000-01-01') -> AgeRules:
    return AgeRules.model_validate(dict(
        code=code,
        challenge_age=21,
        age_check_methods='id credit-card',
        in_force_from=in_force_from,
        source='https://example.com/law',
    ))


COUNTRY = rule('XA')
STATE = rule('XA-ST')
FUTURE_STATE = rule('XA-FU', in_force_from='2999-01-01')


def load(rows: str) -> dict[str, AgeRules]:
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'age-rules.csv'
        path.write_text(HEADER + rows)
        return load_age_rules(path)


@patch.dict(
    AGE_RULES,
    {'XA': COUNTRY, 'XA-ST': STATE, 'XA-FU': FUTURE_STATE},
    clear=True,
)
class TestAgeRules(unittest.TestCase):
    def test_subdivision_rule_wins(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-ST'), STATE)

    def test_country_rule_covers_other_subdivisions(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-OT'), COUNTRY)
        self.assertEqual(age_rules('XA', None), COUNTRY)

    def test_rule_not_yet_in_force_is_skipped(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-FU'), COUNTRY)

    def test_no_rule_elsewhere(self) -> None:
        self.assertIsNone(age_rules('XB', 'XB-ST'))
        self.assertIsNone(age_rules(None, None))
        self.assertIsNone(challenge_age('XB', None))
        self.assertEqual(age_check_methods('XB', None), ())

    def test_rule_values(self) -> None:
        self.assertEqual(challenge_age('XA', None), 21)
        self.assertEqual(age_check_methods('XA', None), ('id', 'credit-card'))


class TestLoadAgeRules(unittest.TestCase):
    def test_loads_rows(self) -> None:
        rules = load('GB,25,id,2025-07-25,https://example.com/gb\n')
        self.assertEqual(rules['GB'].age_check_methods, ('id',))

    def test_rejects_unknown_method(self) -> None:
        with self.assertRaises(ValidationError):
            load('GB,25,selfie,2025-07-25,https://example.com/gb\n')

    def test_rejects_missing_source(self) -> None:
        with self.assertRaises(ValidationError):
            load('GB,25,id,2025-07-25,\n')

    def test_rejects_repeated_place(self) -> None:
        with self.assertRaises(ValueError):
            load(
                'GB,25,id,2025-07-25,https://example.com/gb\n'
                'GB,21,id,2025-07-25,https://example.com/gb\n'
            )

    def test_bundled_rules_load(self) -> None:
        load_age_rules(Path(agerules.__file__).with_name('age-rules.csv'))


if __name__ == '__main__':
    unittest.main()
