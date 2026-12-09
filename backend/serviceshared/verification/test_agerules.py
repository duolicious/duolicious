import json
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


BUNDLED_RULES = Path(agerules.__file__).with_name('age-rules.json')

LOCATIONS = (
    Path(agerules.__file__).parents[2] / 'locations' / 'locations.json')


COUNTRY = AgeRules(challenge_age=21, age_check_methods=('id', 'credit-card'))
STATE = AgeRules(challenge_age=25, age_check_methods=('id',))

GB = '"challenge_age": 25'


def load(text: str) -> dict[str, AgeRules]:
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'age-rules.json'
        path.write_text(text)
        return load_age_rules(path)


@patch.dict(
    AGE_RULES,
    {'XA': COUNTRY, 'XA-ST': STATE},
    clear=True,
)
class TestAgeRules(unittest.TestCase):
    def test_subdivision_rule_wins(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-ST'), STATE)

    def test_country_rule_covers_other_subdivisions(self) -> None:
        self.assertEqual(age_rules('XA', 'XA-OT'), COUNTRY)
        self.assertEqual(age_rules('XA', None), COUNTRY)

    def test_no_rule_elsewhere(self) -> None:
        self.assertIsNone(age_rules('XB', 'XB-ST'))
        self.assertIsNone(age_rules(None, None))
        self.assertIsNone(challenge_age('XB', None))
        self.assertEqual(age_check_methods('XB', None), ())

    def test_rule_values(self) -> None:
        self.assertEqual(challenge_age('XA', None), 21)
        self.assertEqual(age_check_methods('XA', None), ('id', 'credit-card'))


class TestLoadAgeRules(unittest.TestCase):
    def test_loads_rules(self) -> None:
        rules = load('{"GB": {%s, "age_check_methods": ["id"]}}' % GB)
        self.assertEqual(rules['GB'].age_check_methods, ('id',))

    def test_rejects_unknown_method(self) -> None:
        with self.assertRaises(ValidationError):
            load('{"GB": {%s, "age_check_methods": ["selfie"]}}' % GB)

    def test_rejects_bad_place_code(self) -> None:
        with self.assertRaises(ValidationError):
            load('{"England": {%s, "age_check_methods": ["id"]}}' % GB)

    def test_rejects_repeated_place(self) -> None:
        with self.assertRaises(ValueError):
            load(
                '{"GB": {%s, "age_check_methods": ["id"]}, '
                '"GB": {%s, "age_check_methods": ["id"]}}' % (GB, GB)
            )

    def test_bundled_rules_load(self) -> None:
        load_age_rules(BUNDLED_RULES)


class TestBundledRulesMatchLocations(unittest.TestCase):
    def setUp(self) -> None:
        self.rules = load_age_rules(BUNDLED_RULES)
        self.places: list[tuple[str, str | None, str]] = [
            (l['country_code'], l['subdivision_code'], l['long_friendly'])
            for l in json.loads(LOCATIONS.read_text())
        ]

    def test_every_rule_names_a_known_place(self) -> None:
        known = (
            {country for country, _, _ in self.places} |
            {subdivision for _, subdivision, _ in self.places})

        self.assertEqual([code for code in self.rules if code not in known], [])

    def test_subdivision_rules_cover_their_whole_country(self) -> None:
        countries = {code.split('-')[0] for code in self.rules if '-' in code}

        uncoded = [
            name
            for country, subdivision, name in self.places
            if country in countries and subdivision is None
        ]

        self.assertEqual(uncoded, [])


if __name__ == '__main__':
    unittest.main()
