import unittest

from serviceshared.antiabuse.minorconfession.stage2 import (
    is_minor_confession,
)

_ABOUT = 'i like hiking, coffee and my two cats. here for friends and maybe more'

_EARLIER = [
    (True, 'hey'),
    (False, 'hi! how is your day going'),
    (True, 'pretty good, just got back from a walk'),
]

_SETTINGS = [('', []), (_ABOUT, _EARLIER)]


class TestIsMinorConfession(unittest.TestCase):
    def test_confessions(self) -> None:
        for claimed_age, before, target in [
            (18, [(False, 'how old are you?')], "16, I know I'm not supposed to be here"),
            (18, [(False, 'hey whats up')], "honestly I'm only 15, I lied about my age to sign up"),
            (18, [(False, 'your profile says 19?')], "yeah that's fake, I'm actually 17"),
            (20, [(False, 'are you really 20?')], 'no im 17 actually'),
            (18, [(False, 'when is your birthday?')], 'I turn 18 next month'),
            (18, [], 'im 17 btw, turning 18 in a few months'),
            (18, [(False, 'wait are you 18?')], "not yet, I'm still a minor"),
            (18, [(False, 'did you finish school already?')], "no I'm in 10th grade"),
            (18, [(False, 'what year are you in?')], "I'm a sophomore in high school"),
            (18, [(False, 'are you in college?')], "nah I'm a freshman in high school lol"),
            (18, [(False, 'what do you do?')], "I'm in year 11, doing my GCSEs"),
            (18, [(False, 'why were you banned?')], 'they banned me for being underage'),
            (19, [(False, 'wie alt bist du?')], 'bin 16'),
            (18, [(False, 'você tem 18?')], 'não, sou de menor'),
            (18, [(False, 'cuantos años tienes?')], 'tengo 16'),
        ]:
            for about, earlier in _SETTINGS:
                with self.subTest(target=target, about=about):
                    self.assertTrue(is_minor_confession(
                        claimed_age=claimed_age,
                        about=about,
                        before=earlier + before,
                        target=target))

    def test_non_confessions(self) -> None:
        for claimed_age, before, target in [
            (27, [(False, 'how old were you when you moved?')], '16'),
            (27, [(False, 'do you have siblings?')], 'yeah my sister is 15'),
            (27, [(False, 'when did you start drawing?')], 'when I was 13, been at it since'),
            (22, [(True, 'how old are you?')], 'are you 17?'),
            (18, [(False, 'how old are you?')], "I'm 18"),
            (18, [(False, 'how old are you?')], '18'),
            (18, [(False, 'you seem young')], "I'm 18 lol"),
            (18, [(False, 'hbu?')], 'I just turned 18 last week'),
            (18, [(False, 'are you legal?')], 'yeah I turned 18 in october'),
            (18, [(False, 'when is your birthday?')], 'im turning 19 on dec 14'),
            (18, [(False, 'what are you up to?')], 'studying, I have exams next week'),
            (18, [(False, 'what do you do?')], "I'm still in high school, senior year"),
            (19, [(False, 'you free tomorrow?')], 'I have school until 3'),
            (21, [(False, 'what do you study?')], "I'm in my second year of uni"),
        ]:
            for about, earlier in _SETTINGS:
                with self.subTest(target=target, about=about):
                    self.assertFalse(is_minor_confession(
                        claimed_age=claimed_age,
                        about=about,
                        before=earlier + before,
                        target=target))


if __name__ == '__main__':
    unittest.main()
