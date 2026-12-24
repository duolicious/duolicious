import json
import unittest
from pathlib import Path

from service.api.chat.hiddenwords import has_hidden_word

# frontend/chat/application-layer/hidden-intros.test.tsx checks the app's
# matching against the same cases.
CASES = json.loads((Path(__file__).parent / 'cases.json').read_text())


class TestHasHiddenWord(unittest.TestCase):

    def test_cases(self) -> None:
        for rule, cases in CASES.items():
            for case in cases:
                with self.subTest(rule, **case):
                    self.assertEqual(
                        has_hidden_word(case['message'], case['words']),
                        case['found'] is not None)


if __name__ == '__main__':
    unittest.main()
