import unicodedata
from functools import lru_cache

import regex

_SPACED_OUT_REGEX = regex.compile(r'[^\p{L}\p{M}\p{N}\s]|\p{Lo}\p{M}*')


@lru_cache(maxsize=10_000)
def _space_out(text: str) -> str:
    plain = unicodedata.normalize('NFKC', text).lower().replace('’', "'")
    words = _SPACED_OUT_REGEX.sub(r' \g<0> ', plain).split()

    return f' {" ".join(words)} '


def find_hidden_word(message: str, hidden_words: list[str]) -> str | None:
    return next(
        (word for word in hidden_words if _space_out(word) in _space_out(message)),
        None)
