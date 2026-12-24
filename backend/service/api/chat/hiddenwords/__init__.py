import unicodedata

import regex

_SPACED_OUT_REGEX = regex.compile(r'[^\p{L}\p{M}\p{N}\s]|\p{Lo}\p{M}*')


def _space_out(text: str) -> str:
    plain = unicodedata.normalize('NFKC', text).lower().replace('’', "'")
    words = _SPACED_OUT_REGEX.sub(r' \g<0> ', plain).split()

    return f' {" ".join(words)} '


def has_hidden_word(message: str, hidden_words: list[str]) -> bool:
    spaced_out_message = _space_out(message)

    return any(_space_out(word) in spaced_out_message for word in hidden_words)
