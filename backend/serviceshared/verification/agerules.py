import json
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, TypeAdapter

from serviceshared.duoenv.shared import AGE_RULES_FILE

AgeCheckMethod = Literal['id', 'credit-card']

PlaceCode = Annotated[
    str, StringConstraints(pattern=r'^[A-Z]{2}(-[A-Z0-9]{1,3})?$')]


class AgeRules(BaseModel, frozen=True):
    challenge_age: Annotated[int, Field(ge=18)]
    age_check_methods: Annotated[tuple[AgeCheckMethod, ...], Field(min_length=1)]


_AGE_RULES_ADAPTER = TypeAdapter(dict[PlaceCode, AgeRules])


def _reject_repeated_places(
    pairs: list[tuple[str, object]],
) -> dict[str, object]:
    places = dict(pairs)
    if len(places) != len(pairs):
        raise ValueError('a place is listed more than once')
    return places


def load_age_rules(path: Path) -> dict[str, AgeRules]:
    return _AGE_RULES_ADAPTER.validate_python(
        json.loads(path.read_text(), object_pairs_hook=_reject_repeated_places))


AGE_RULES = load_age_rules(
    Path(AGE_RULES_FILE) if AGE_RULES_FILE
    else Path(__file__).with_name('age-rules.json'))


def age_rules(
    country_code: str | None,
    subdivision_code: str | None,
) -> AgeRules | None:
    codes = [code for code in (subdivision_code, country_code) if code]
    return next((AGE_RULES[code] for code in codes if code in AGE_RULES), None)


def challenge_age(
    country_code: str | None,
    subdivision_code: str | None,
) -> int | None:
    rules = age_rules(country_code, subdivision_code)
    return rules.challenge_age if rules else None


def age_check_methods(
    country_code: str | None,
    subdivision_code: str | None,
) -> tuple[AgeCheckMethod, ...]:
    rules = age_rules(country_code, subdivision_code)
    return rules.age_check_methods if rules else ()


def verification_required_sql(location: str) -> str:
    codes = ', '.join(f"'{code}'" for code in AGE_RULES)
    return f"""
        ARRAY[{location}.country_code, {location}.subdivision_code]
        && ARRAY[{codes}]::TEXT[]
    """
