import csv
from datetime import date
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field, HttpUrl, field_validator

from serviceshared.duoenv.shared import AGE_RULES_FILE

AgeCheckMethod = Literal['id', 'credit-card']


class AgeRules(BaseModel, frozen=True):
    code: Annotated[str, Field(pattern=r'^[A-Z]{2}(-[A-Z0-9]{1,3})?$')]
    challenge_age: Annotated[int, Field(ge=18)]
    age_check_methods: Annotated[tuple[AgeCheckMethod, ...], Field(min_length=1)]
    in_force_from: date
    source: HttpUrl

    @field_validator('age_check_methods', mode='before')
    @classmethod
    def split_methods(cls, value: object) -> object:
        return value.split() if isinstance(value, str) else value


def load_age_rules(path: Path) -> dict[str, AgeRules]:
    with path.open(newline='') as f:
        rules = [AgeRules.model_validate(row) for row in csv.DictReader(f)]

    by_code = {rule.code: rule for rule in rules}

    if len(by_code) != len(rules):
        raise ValueError(f'{path} lists a place more than once')

    return by_code


AGE_RULES = load_age_rules(
    Path(AGE_RULES_FILE) if AGE_RULES_FILE
    else Path(__file__).with_name('age-rules.csv'))


def age_rules(
    country_code: str | None,
    subdivision_code: str | None,
) -> AgeRules | None:
    today = date.today()
    codes = [code for code in (subdivision_code, country_code) if code]
    return next(
        (
            AGE_RULES[code]
            for code in codes
            if code in AGE_RULES and AGE_RULES[code].in_force_from <= today
        ),
        None,
    )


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
