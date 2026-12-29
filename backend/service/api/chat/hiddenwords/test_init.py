import unittest

from service.api.chat.hiddenwords import find_hidden_word


class TestFindHiddenWord(unittest.TestCase):

    def test_finds_whole_words(self) -> None:
        for message, words, found in [
            ('Add me on TELEGRAM!', ['telegram'], 'telegram'),
            ('My name’s (telegram).', ['telegram'], 'telegram'),
            ('I love telegrams', ['telegram'], None),
            ('What a classic', ['ass'], None),
            ('Peut-être déjà-vu', ['deja', 'tre'], None),
            ('यह कला है', ['कल'], None),
            ('Your  sugar\ndaddy is here', ['sugar daddy'], 'sugar daddy'),
            ('Sugar, daddy?', ['sugar daddy'], None),
            ('Must be 18+', ['18+'], '18+'),
            ('I’m 18', ['18+'], None),
            ('https://t.me/someone', ['t.me'], 't.me'),
            ('Make $$$$ fast', ['$$$'], '$$$'),
            ('Hey🍆there', ['🍆'], '🍆'),
            ("Don't reply", ['don’t'], 'don’t'),
            ('加我微信吧', ['微信'], '微信'),
            ('私のtelegramです', ['telegram'], 'telegram'),
            ('텔레그램으로 와', ['텔레그램'], '텔레그램'),
            ('Join my 𝓽𝓮𝓵𝓮𝓰𝓻𝓪𝓶', ['telegram'], 'telegram'),
            ('Crypto on telegram', ['forex', 'telegram', 'crypto'], 'telegram'),
            ('Add me on tele\u200bgram', ['telegram'], 'telegram'),
            ('Add me on tele\u00adgram', ['telegram'], 'telegram'),
            ('Add me on tele\ufe0fgram', ['telegram'], 'telegram'),
            ('t\u0336e\u0336l\u0336e\u0336gram', ['telegram'], 'telegram'),
            ('Love it ❤️', ['❤'], '❤'),
            ('I’m a 👩‍💻', ['👩‍💻'], '👩‍💻'),
            ('می‌خواهم', ['می‌خواهم'], 'می‌خواهم'),
            ('ﷺ' * 4_990 + ' telegram', ['telegram'], 'telegram'),
            ('Hi ﷺ', ['ﷺ'], 'ﷺ'),
            ('Hello', [], None),
        ]:
            with self.subTest(message=message):
                self.assertEqual(find_hidden_word(message, words), found)


if __name__ == '__main__':
    unittest.main()
