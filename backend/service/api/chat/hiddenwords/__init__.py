import sys
import unicodedata
from functools import lru_cache

import regex

MAX_NORMALIZED_CHAR_LEN = 3

_LONG_CHARS = ''.join(
    char for char in map(chr, range(sys.maxunicode + 1))
    if len(unicodedata.normalize('NFKC', char)) > MAX_NORMALIZED_CHAR_LEN)

_INVISIBLE_OR_STRUCK_THROUGH_REGEX = regex.compile(
    r'[\p{Cf}\p{Default_Ignorable_Code_Point}\u0334-\u0338]')
_NORMALIZED_REGEX = regex.compile(f'[^{_LONG_CHARS}]+')
_SPACED_OUT_REGEX = regex.compile(r'[^\p{L}\p{M}\p{N}\s]|\p{Lo}\p{M}*')


def _space_out(text: str) -> str:
    visible = _INVISIBLE_OR_STRUCK_THROUGH_REGEX.sub('', text)
    normalized = _NORMALIZED_REGEX.sub(
        lambda match: unicodedata.normalize('NFKC', match[0]), visible)
    plain = normalized.lower().replace('’', "'")
    words = _SPACED_OUT_REGEX.sub(r' \g<0> ', plain).split()

    return f' {" ".join(words)} '


_space_out_hidden_word = lru_cache(maxsize=10_000)(_space_out)


def find_hidden_word(message: str, hidden_words: list[str]) -> str | None:
    if not hidden_words:
        return None

    spaced_out_message = _space_out(message)

    return next(
        (
            word for word in hidden_words
            if _space_out_hidden_word(word) in spaced_out_message
        ),
        None)
