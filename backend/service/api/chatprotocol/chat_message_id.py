"""
The base-32 chat_message.id wire codec.

Kept in the protocol layer (free of database/redis imports) so inbound
validation and the service layer share a single definition of the format.
"""
import re


MAX_CHAT_MESSAGE_ID_LEN = 16
_CHAT_MESSAGE_ID_RE = re.compile(rf'^[0-9A-V]{{1,{MAX_CHAT_MESSAGE_ID_LEN}}}$')


def _int_to_base32(number: int) -> str:
    if number == 0:
        return "0"

    digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    result = []
    while number:
        number, rem = divmod(number, 32)
        result.append(digits[rem])

    return "".join(reversed(result))


def _base32_to_int(string: str) -> int:
    return int(string, 32)


def encode_chat_message_id(chat_message_id: int) -> str:
    if chat_message_id < 0:
        raise ValueError(chat_message_id)

    return _int_to_base32(chat_message_id)


def decode_chat_message_id(encoded: str) -> int | None:
    if _CHAT_MESSAGE_ID_RE.fullmatch(encoded) is None:
        return None

    return _base32_to_int(encoded)
