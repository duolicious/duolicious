import unittest
from uuid import UUID

from serviceshared.util import parse_uuid

EXPECTED = UUID('0a1b2c3d-0000-4000-8000-000000000001')


class TestParseUuid(unittest.TestCase):
    def test_valid(self) -> None:
        for value in (
            str(EXPECTED),
            str(EXPECTED).upper(),
            EXPECTED.hex,
        ):
            self.assertEqual(parse_uuid(value), EXPECTED)

    def test_invalid(self) -> None:
        for value in (None, '', '123', 'alice', '$RCAnonymousID:0123abcd'):
            self.assertIsNone(parse_uuid(value))


if __name__ == '__main__':
    unittest.main()
