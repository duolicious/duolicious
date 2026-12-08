import unittest
from serviceshared.antiabuse.lodgereport import (
    ReportSource,
    is_bot_report,
    is_underage_report,
    report_subject,
    report_template,
)

class TestIsOffensive(unittest.TestCase):

    def test_is_bot_report(self) -> None:
        self.assertTrue(is_bot_report("bot__"))
        self.assertTrue(is_bot_report("IT'S A DAMN BOT AGAIN"))
        self.assertTrue(is_bot_report("They asked for money (it's a bot)"))
        self.assertTrue(is_bot_report("cat fish"))
        self.assertTrue(is_bot_report("they're a catfish"))
        self.assertTrue(is_bot_report("catfishing"))

    def test_is_not_bot_report(self) -> None:
        self.assertFalse(is_bot_report("they were mean to me"))
        self.assertFalse(is_bot_report("racism"))
        self.assertFalse(is_bot_report("They asked for money"))

    def test_is_underage_report(self) -> None:
        self.assertTrue(is_underage_report("MINOR"))
        self.assertTrue(is_underage_report("they're underage"))
        self.assertTrue(is_underage_report("under-age"))
        self.assertTrue(is_underage_report("under 18"))
        self.assertTrue(is_underage_report("they're not 18"))
        self.assertTrue(is_underage_report("Not eighteen!!"))
        self.assertTrue(is_underage_report("they arent 18"))
        self.assertTrue(is_underage_report("she isn't an adult"))
        self.assertTrue(is_underage_report("under the age of 18"))
        self.assertTrue(is_underage_report("said they're 16yo"))
        self.assertTrue(is_underage_report("15 y/o"))
        self.assertTrue(is_underage_report("17 years old"))
        self.assertTrue(is_underage_report(
            "This is a 15 year old on this platform"))
        self.assertTrue(is_underage_report("a 15-year-old"))
        self.assertTrue(is_underage_report("16yr old"))
        self.assertTrue(is_underage_report("14 yrs old"))
        self.assertTrue(is_underage_report("15 years old"))
        self.assertTrue(is_underage_report("She claims to be 15 on her bio"))
        self.assertTrue(is_underage_report(
            "profile bio says they are 15 (26-11)"))
        self.assertTrue(is_underage_report("bio says they're 16"))
        self.assertTrue(is_underage_report("still in high school"))
        self.assertTrue(is_underage_report("literally a kid"))
        self.assertTrue(is_underage_report("she is actually 16"))
        self.assertTrue(is_underage_report("he's 15"))
        self.assertTrue(is_underage_report("they're only 17"))
        self.assertTrue(is_underage_report("she is 16 in her bio"))
        self.assertTrue(is_underage_report("I think she's not even 18"))
        self.assertTrue(is_underage_report("talks about dating minors"))
        self.assertTrue(is_underage_report("teenagers on here"))

    def test_is_not_underage_report(self) -> None:
        self.assertFalse(is_underage_report("they were mean to me"))
        self.assertFalse(is_underage_report("are you kidding me"))
        self.assertFalse(is_underage_report("18 years old and rude"))
        self.assertFalse(is_underage_report("117 years old"))
        self.assertFalse(is_underage_report(
            "they said offensive things about minorities"))
        self.assertFalse(is_underage_report("she is 18"))
        self.assertFalse(is_underage_report("he's 170cm, not 190cm"))
        self.assertFalse(is_underage_report("she is 15 minutes away"))
        self.assertFalse(is_underage_report("this is 10 times worse"))

    def test_report_subject(self) -> None:
        def subject(
            source: ReportSource,
            reason: str,
            moderation: str | None,
        ) -> str:
            return report_subject(
                report_obj=[
                    dict(id=12, times_reported=0, moderation=None),
                    dict(id=34, times_reported=5, moderation=moderation),
                    dict(id=56, times_reported=7, moderation='shadow banned'),
                ],
                source=source,
                reason=reason,
            )

        self.assertEqual(
            subject('member report', 'rude', None),
            "Report: (5) 12 - 34",
        )
        self.assertEqual(
            subject('member report', 'rude', 'shadow banned'),
            "Report: (5) 12 - 34 [member report] [shadow banned]",
        )
        self.assertEqual(
            subject('member report', 'bot', 'verification required'),
            "Report: (5) 12 - 34 [member report] [verification required]",
        )
        self.assertEqual(
            subject('member report', 'not 18', None),
            "Report: (5) 12 - 34 [member report] [underage]",
        )
        self.assertEqual(
            subject(
                'chat model',
                'Automatically lodged report: Child safety (chat)',
                None),
            "Report: (5) 12 - 34 [chat model] [underage]",
        )
        self.assertEqual(
            subject(
                'profile reporter',
                'Automatically lodged report: Child safety, Asking for money',
                'shadow banned'),
            "Report: (5) 12 - 34 [profile reporter] [shadow banned] [underage]",
        )
        self.assertEqual(
            subject(
                'profile reporter',
                'Automatically lodged report: Offering money',
                'shadow banned'),
            "Report: (5) 12 - 34 [profile reporter] [shadow banned]",
        )
        self.assertEqual(
            subject(
                'profile reporter',
                'Automatically lodged report: Asking for money',
                None),
            "Report: (5) 12 - 34 [profile reporter]",
        )
        self.assertEqual(
            subject(
                'high-risk model',
                'Automatically required photo verification. '
                'High-risk score 12 h after sign-up: 0.170.',
                'verification required'),
            "Report: (5) 12 - 34 [high-risk model] [verification required]",
        )
        self.assertEqual(
            subject(
                'high-risk model',
                'Dry run: would have shadow banned them. '
                'High-risk score at sign-up: 0.999.',
                None),
            "Report: (5) 12 - 34 [high-risk model]",
        )

    def test_report_template_sections(self) -> None:
        def person(role: str, name: str) -> dict[str, object]:
            return dict(
                id=1,
                role=role,
                name=name,
                token=f'{name}-token',
                photo_links=[f'https://example.com/{name}.jpg'],
            )

        def sections(people: list[dict[str, object]]) -> list[str]:
            template = report_template(
                report_obj=people,
                reason='Automatically lodged report: Child safety (chat)',
                last_messages=[],
            )

            return template.split('<div ')[1:]

        self.assertEqual(
            len(sections([person('Reporter', 'bot'), person('Accused', 'sam')])),
            2,
        )

        reporter, accused, other = sections([
            person('Reporter', 'bot'),
            person('Accused', 'sam'),
            person('Other person', '<alex>'),
        ])

        self.assertIn('REPORTER (bot)', reporter)
        self.assertIn('/admin/ban-link/bot-token', reporter)
        self.assertIn('/admin/shadow-ban-link/bot-token', reporter)
        self.assertNotIn('mark-safe-link', reporter)
        self.assertNotIn('sam', reporter)

        self.assertIn('ACCUSED (sam)', accused)
        self.assertIn('https://example.com/sam.jpg', accused)
        self.assertIn('/admin/ban-link/sam-token', accused)
        self.assertIn('/admin/shadow-ban-link/sam-token', accused)
        self.assertIn('/admin/mark-safe-link/sam-token', accused)
        self.assertNotIn('bot-token', accused)
        self.assertNotIn('alex', accused)

        self.assertIn('OTHER PERSON (&lt;alex&gt;)', other)
        self.assertIn('/admin/ban-link/<alex>-token', other)
        self.assertIn('/admin/shadow-ban-link/<alex>-token', other)
        self.assertNotIn('mark-safe-link', other)
        self.assertNotIn('sam', other)
