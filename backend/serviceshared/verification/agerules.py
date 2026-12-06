from dataclasses import dataclass
from typing import Literal

AgeCheckMethod = Literal['id', 'credit-card']


@dataclass(frozen=True)
class AgeRules:
    challenge_age: int
    age_check_methods: tuple[AgeCheckMethod, ...]


DEFAULT_AGE_RULES = AgeRules(
    challenge_age=25,
    age_check_methods=('id', 'credit-card'),
)

AGE_RULES: dict[str, AgeRules] = {
    'BR': AgeRules(
        challenge_age=25,
        age_check_methods=('id',),
    ),
}


def age_rules(
    country_code: str | None,
    subdivision_code: str | None,
) -> AgeRules:
    codes = [code for code in (subdivision_code, country_code) if code]
    return next(
        (AGE_RULES[code] for code in codes if code in AGE_RULES),
        DEFAULT_AGE_RULES,
    )
