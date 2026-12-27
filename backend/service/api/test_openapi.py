import unittest

from service.api import app


class TestOpenapi(unittest.TestCase):
    def test_every_endpoint_is_documented(self) -> None:
        for path, operations in app.openapi()['paths'].items():
            for method, operation in operations.items():
                with self.subTest(method=method, path=path):
                    self.assertIn('description', operation)

                    ok = operation['responses'].get('200', {})
                    for media_type in ok.get('content', {}).values():
                        self.assertTrue(
                            media_type['schema'].keys() - {'title'})
