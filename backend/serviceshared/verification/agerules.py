from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, TypeAdapter

from serviceshared.duoenv.shared import AGE_RULES_FILE

PlaceCode = Annotated[
    str, StringConstraints(pattern=r'^[A-Z]{2}(-[A-Z0-9]{1,3})?$')]


class AgeRules(BaseModel, frozen=True):
    challenge_age: Annotated[int, Field(ge=18)]


_AGE_RULES_ADAPTER = TypeAdapter(dict[PlaceCode, AgeRules])


def load_age_rules(path: Path) -> dict[str, AgeRules]:
    return _AGE_RULES_ADAPTER.validate_json(path.read_text())


AGE_RULES = load_age_rules(
    Path(AGE_RULES_FILE) if AGE_RULES_FILE
    else Path(__file__).with_name('age-rules.json'))

DEFAULT_AGE_RULES = AgeRules(challenge_age=18)


def age_rules(
    country_code: str | None,
    subdivision_code: str | None,
) -> AgeRules:
    codes = [code for code in (subdivision_code, country_code) if code]
    return next(
        (AGE_RULES[code] for code in codes if code in AGE_RULES),
        DEFAULT_AGE_RULES)


def verification_required_sql(location: str) -> str:
    codes = ', '.join(f"'{code}'" for code in AGE_RULES)
    return f"""
        ARRAY[{location}.country_code, {location}.subdivision_code]
        && ARRAY[{codes}]::TEXT[]
    """
