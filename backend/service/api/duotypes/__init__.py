from typing import (
    ClassVar,
    DefaultDict,
    Dict,
    List,
    Annotated,
    Literal,
    TypeAlias,
    Union,
)
from collections.abc import MutableMapping
from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    Json,
    RootModel,
    StringConstraints,
    field_validator,
    model_validator,
    ValidationError,
    TypeAdapter,
)
from datetime import datetime, date
from decimal import Decimal
from uuid import UUID
from dateutil.relativedelta import relativedelta
from PIL import Image
from pillow_heif import register_heif_opener
from serviceshared import constants
from serviceshared.paypal import PaypalSale, PaypalSubscription
import io
import base64
import binascii
import hashlib
from service.api.duoaudio import decode_base64_audio
import traceback
from serviceshared.antiabuse.antirude import profile
from serviceshared.antiabuse.antispam.urldetector import has_url
from serviceshared.antiabuse.antispam.phonenumberdetector import detect_phone_numbers
from serviceshared.antiabuse.antispam.solicitation import has_solicitation
from serviceshared.util import human_readable_size_metric
from service.api.duohash import md5

register_heif_opener()

SortBy: TypeAlias = Literal[
    'Match percentage',
    'Similar clubs',
    'Longer conversations',
    'Distance',
    'Recently online',
]

SatisfactionSurveyMoment: TypeAlias = Literal[
    'new member app open',
    'mutual conversation',
    'new member mutual conversation',
    'high match intro reply',
    'long sitting',
    'qa answers',
    'verification',
    'own personality',
]

LookingFor: TypeAlias = Literal[
    'Friends',
    'Short-term dating',
    'Long-term dating',
    'Marriage',
    'Something casual',
]

MAX_HIDDEN_WORDS = 1000

HiddenWord = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=100),
]

HiddenWords = Annotated[
    List[HiddenWord],
    Field(min_length=1, max_length=MAX_HIDDEN_WORDS),
]

CLUB_PATTERN = r"""^[a-zA-Z0-9/#'":_-]+( [a-zA-Z0-9/#'":_-]+)*$"""
CLUB_MAX_LEN = 42
PATCH_PROFILE_INFO_LOOKUP_BASICS = frozenset({
    'orientation',
    'ethnicity',
    'body_type',
    'smoking',
    'drinking',
    'drugs',
    'long_distance',
    'relationship_status',
    'has_kids',
    'wants_kids',
    'exercise',
    'religion',
    'star_sign',
})
PATCH_PROFILE_INFO_NULL_BASICS = frozenset({
    'occupation',
    'education',
    'height',
})
PATCH_PROFILE_INFO_NULLABLE_FIELDS = (
    PATCH_PROFILE_INFO_LOOKUP_BASICS | PATCH_PROFILE_INFO_NULL_BASICS
)


def _normalize_email_input(value: object) -> object:
    if not isinstance(value, str):
        return value
    return value.lower().strip() if value else ''


def _string_field(values: MutableMapping[str, object], key: str) -> str:
    value = values[key]
    if not isinstance(value, str):
        raise ValueError(f'Field {key} must be a valid string')
    return value


def _normalize_club_name(value: object) -> object:
    # Non-str values pass through so pydantic's type layer reports them
    # instead of this raising AttributeError.
    if not isinstance(value, str):
        return value
    straightened = value.translate(
        str.maketrans('\u2018\u2019\u201c\u201d', "''\"\""))
    return ' '.join(straightened.split()).lower()


ClubName = Annotated[
    str,
    BeforeValidator(_normalize_club_name),
    StringConstraints(pattern=CLUB_PATTERN, min_length=1, max_length=CLUB_MAX_LEN),
]

# Optional variant for /request-otp, /sign-in-with-google,
# /sign-in-with-apple, /sign-in-with-discord, where the client passes a
# pending-club-invite name.
PendingClubName = Annotated[
    str | None,
    BeforeValidator(_normalize_club_name),
]

SignUpRef = Annotated[str | None, Field(min_length=1, max_length=256)]

RedirectTarget = Literal['web', 'apex', 'app']

_club_name_adapter = TypeAdapter(ClubName)


def parse_club_name(value: object) -> str | None:
    """Returns the canonical club name, or None if invalid. For call
    sites that want to 404 or skip on bad input rather than raise."""
    try:
        return _club_name_adapter.validate_python(value)
    except ValidationError:
        return None

HEX_COLOR_PATTERN = r"^#[0-9a-fA-F]{6}$"

MIN_NAME_LEN = 1
MAX_NAME_LEN = 64

MIN_ABOUT_LEN = 0
MAX_ABOUT_LEN = 10000

MAX_IMAGE_DIM = 5000
MIN_IMAGE_DIM = 50

MAX_GIF_DIM = 800
MIN_GIF_DIM = 10

MIN_PHOTO_POSITION = 1
MAX_PHOTO_POSITION = 7


class FieldValidationError(Exception):
    """Reject a single request field from outside a pydantic validator.

    Some checks (e.g. the async anti-abuse lookups in `person`) can't run inside
    a synchronous pydantic validator, so they raise this instead. The API
    renders it to the client exactly like a pydantic field-validation failure;
    see `service/api/errors.py`."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field
        self.message = message


def validate_gif_dimensions(larger_dim: int, smaller_dim: int) -> None:
    if larger_dim > MAX_GIF_DIM:
        raise ValueError(
                f'Image must be less than '
                f'{MAX_GIF_DIM}x{MAX_GIF_DIM} '
                'pixels')

    if smaller_dim < MIN_GIF_DIM:
        raise ValueError(
                f'Image must be greater than '
                f'{MIN_GIF_DIM}x{MIN_GIF_DIM} '
                'pixels')


def validate_image_dimensions(larger_dim: int, smaller_dim: int) -> None:
    if larger_dim > MAX_IMAGE_DIM:
        raise ValueError(
                f'Image must be less than '
                f'{MAX_IMAGE_DIM}x{MAX_IMAGE_DIM} '
                'pixels')

    if smaller_dim < MIN_IMAGE_DIM:
        raise ValueError(
                f'Image must be greater than '
                f'{MIN_IMAGE_DIM}x{MIN_IMAGE_DIM} '
                'pixels')


class ClubItem(BaseModel):
    name: str
    count_members: int
    search_preference: bool | None


class Base64AudioFile(BaseModel):
    base64: str
    bytes: bytes

    @model_validator(mode='before')
    def convert_base64(cls, values: object) -> object:
        if not isinstance(values, dict):
            return values

        decoded_bytes = decode_base64_audio(_string_field(values, 'base64'))

        if isinstance(decoded_bytes, ValueError):
            raise decoded_bytes

        values['bytes'] = decoded_bytes

        return values
    class Config:
        arbitrary_types_allowed = True

# Even though this class has a very generic name, it's used exclusively for
# uploading photos
class Base64File(BaseModel):
    position: int = Field(ge=MIN_PHOTO_POSITION, le=MAX_PHOTO_POSITION)
    base64: str
    bytes: bytes
    image: Image.Image
    top: int
    left: int
    md5_hash: str

    @model_validator(mode='before')
    def convert_base64(cls, values: object) -> object:
        if not isinstance(values, dict):
            return values

        try:
            base64_value = _string_field(values, 'base64').split(',')[-1]
        except:
            raise ValueError('Field base64 must be a valid base64 string')

        try:
            decoded_bytes = base64.b64decode(base64_value)
        except binascii.Error as e:
            raise ValueError(f'Field base64 must be a valid base64 string')

        if len(decoded_bytes) > constants.MAX_IMAGE_BYTES:
            raise ValueError(
                f'File must be smaller than '
                f'{human_readable_size_metric(constants.MAX_IMAGE_BYTES)}')

        try:
            image = Image.open(io.BytesIO(decoded_bytes))
        except:
            raise ValueError(f'Base64 string is valid but is not an image')

        md5_hash = md5(base64_value)

        # The banned-photo check needs the async DB, which pydantic validators
        # can't await, so every handler accepting a Base64File must run it
        # itself (via person.rudecheck.reject_rude_or_banned).

        width, height = image.size

        larger_dim = max(width, height)
        smaller_dim = min(width, height)

        if image.format == 'GIF':
            validate_gif_dimensions(larger_dim, smaller_dim)
        else:
            validate_image_dimensions(larger_dim, smaller_dim)

        values['image'] = image
        values['bytes'] = decoded_bytes
        values['md5_hash'] = md5_hash

        return values

    class Config:
        arbitrary_types_allowed = True


class PhotoAssignments(RootModel[Dict[int, int]]):
    @field_validator("root")
    @classmethod
    def validate_root(cls, root: Dict[int, int]) -> Dict[int, int]:
        values = list(root.values())

        if len(values) != len(set(values)):
            raise ValueError('Many photos were assigned to one position')

        for k, v in root.items():
            # Validate that both keys and values are within the allowed range
            if not (MIN_PHOTO_POSITION <= k <= MAX_PHOTO_POSITION):
                raise ValueError('Invalid photo position')
            if not (MIN_PHOTO_POSITION <= v <= MAX_PHOTO_POSITION):
                raise ValueError('Invalid photo position')

            if k == v:
                raise ValueError("Item can't be assigned to itself")

        if not root:
            raise ValueError('Must have at least one assignment')

        return root

class Theme(BaseModel):
    title_color: str = Field(pattern=HEX_COLOR_PATTERN)
    body_color: str = Field(pattern=HEX_COLOR_PATTERN)
    background_color: str = Field(pattern=HEX_COLOR_PATTERN)


class SessionInfo(BaseModel):
    email: str
    session_token_hash: str
    person_id: int | None
    person_uuid: str | None
    onboarded: bool = False
    signed_in: bool
    pending_club_name: str | None

    @model_validator(mode='before')
    def set_onboarded(cls, values: object) -> object:
        if not isinstance(values, dict):
            return values

        values['onboarded'] = values.get('person_id') is not None
        return values


class PostAnswer(BaseModel):
    question_id: int
    answer: bool | None
    public: bool


class DeleteAnswer(BaseModel):
    question_id: int


# The number of questions an unauthenticated user may answer before signing up.
# Must match `PUBLIC_ANSWER_LIMIT` in the frontend
PUBLIC_ANSWER_LIMIT = 10


class PublicAnswer(BaseModel):
    question_id: int
    answer: bool | None
    public: bool = True


class Coordinates(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class SearchQuery(BaseModel):
    n: int | None = Field(default=None, ge=0, le=50)
    o: int | None = Field(default=None, ge=0)
    club: str | None = None


class ClubCardQuery(BaseModel):
    name: ClubName


class PublicAnswers(RootModel[Annotated[
    List[PublicAnswer], Field(max_length=PUBLIC_ANSWER_LIMIT)]]):
    pass


class PublicGenders(RootModel[List[str]]):
    pass


class PublicSearchQuery(BaseModel):
    answers: Json[PublicAnswers] | None = None
    gender: Json[PublicGenders] | None = None
    min_age: int | None = Field(default=None, ge=18, le=99)
    max_age: int | None = Field(default=None, ge=18, le=99)
    n: int = Field(default=10, ge=0, le=50)
    o: int = Field(default=0, ge=0)


class ProspectProfileQuery(BaseModel):
    similar_profiles: Json[PublicAnswers] | bool = False


class SignInRequest(BaseModel):
    pending_club_name: PendingClubName = Field(
        default=None,
        pattern=CLUB_PATTERN,
        min_length=1,
        max_length=CLUB_MAX_LEN,
    )
    ref: SignUpRef = None


ExperimentLabel = Annotated[str, StringConstraints(pattern=r'^[a-z0-9-]{1,64}$')]


class PostFinishOnboarding(BaseModel):
    web_visitor_id: UUID | None = None


class PostExperimentExposure(BaseModel):
    web_visitor_id: UUID
    experiment: ExperimentLabel
    variant: ExperimentLabel


class PostRequestOtp(SignInRequest):
    email: EmailStr
    answers: List[PublicAnswer] = Field(
        default_factory=list, max_length=PUBLIC_ANSWER_LIMIT)

    @field_validator('email', mode='before')
    def validate_email(cls, value: object) -> object:
        return _normalize_email_input(value)


class PostCheckOtp(BaseModel):
    otp: str = Field(pattern=r"^\d{6}$")


class PostSignInWithGoogle(SignInRequest):
    # Google ID token (a JWT). Verified server-side against Google's JWKS.
    id_token: str = Field(min_length=1, max_length=4096)


class PostSignInWithApple(SignInRequest):
    # Apple identity token (a JWT). Verified server-side against Apple's JWKS.
    identity_token: str = Field(min_length=1, max_length=4096)
    # Random hex string the client passed to Apple as the `nonce` parameter
    # (native `signInAsync({ nonce })` on iOS, `&nonce=` URL param on
    # web/Android). Apple echoes it verbatim into the JWT's `nonce` claim;
    # the backend compares the two to bind the token to this client session.
    nonce: str = Field(min_length=16, max_length=128, pattern=r'^[a-zA-Z0-9_-]+$')


class PostSignInWithDiscord(SignInRequest):
    code: str = Field(min_length=1, max_length=256)
    code_verifier: str = Field(pattern=r'^[a-zA-Z0-9._~-]{43,128}$')
    state: str

    @model_validator(mode='after')
    def check_state(self) -> "PostSignInWithDiscord":
        digest = hashlib.sha256(self.code_verifier.encode()).digest()
        challenge = base64.urlsafe_b64encode(digest).rstrip(b'=').decode()
        if not self.state.startswith(f'{challenge}.'):
            raise ValueError('state does not match code_verifier')
        return self


class GetDiscordAuthorize(BaseModel):
    redirect_target: RedirectTarget
    code_challenge: str = Field(pattern=r'^[a-zA-Z0-9_-]{43}$')


class GetDiscordCallback(BaseModel):
    state: str
    code: str | None = None
    error: str | None = None


class SocialClaims(BaseModel):
    sub: str
    email: str
    email_verified: bool

    @field_validator('email', mode='before')
    def validate_email(cls, value: object) -> object:
        return _normalize_email_input(value)


class PatchOnboardeeInfo(BaseModel):
    name: str | None = Field(
        default=None,
        min_length=MIN_NAME_LEN,
        max_length=MAX_NAME_LEN,
    )
    date_of_birth: str | None = None
    location: str | None = Field(default=None, min_length=1)
    coordinates: Coordinates | None = None
    gender: str | None = Field(default=None, min_length=1)
    other_peoples_genders: List[str] | None = Field(default=None, min_length=1)

    @field_validator('name', mode='before')
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return value
        return value.strip()

    @field_validator('other_peoples_genders')
    @classmethod
    def validate_other_peoples_genders(
        cls,
        value: List[str] | None,
    ) -> List[str] | None:
        if value is None:
            return value
        for gender in value:
            if len(gender) < 1:
                raise ValueError('each gender must be at least 1 character long')
        return value

    @field_validator('date_of_birth')
    def age_must_be_18_or_up(cls, date_of_birth: str | None) -> str | None:
        if date_of_birth is None:
            return date_of_birth
        date_of_birth_date = datetime.strptime(date_of_birth, '%Y-%m-%d').date()
        today = date.today()
        age = relativedelta(today, date_of_birth_date).years
        if age < 18:
            raise ValueError('Age must be 18 or up')
        return date_of_birth

    # The rude-name check needs the async DB, so it runs in the handler
    # (person.patch_onboardee_info), not here — see Base64File above.

    @model_validator(mode='after')
    def check_exactly_one(self) -> "PatchOnboardeeInfo":
        if len(self.__pydantic_fields_set__) != 1:
            raise ValueError('Exactly one value must be set')

        [field_name] = self.__pydantic_fields_set__
        field_value = getattr(self, field_name)

        if field_value is None:
            raise ValueError(f'Field {field_name} must not be None')

        return self

    class Config:
        arbitrary_types_allowed = True


class DeleteProfileInfo(BaseModel):
    files: List[int] | None = Field(
        default=None,
        min_length=1,
        max_length=MAX_PHOTO_POSITION,
    )

    audio_files: List[int] | None = Field(
        default=None,
        min_length=1,
        max_length=1,
    )

    @field_validator("files")
    @classmethod
    def validate_files(
        cls,
        files: List[int] | None,
    ) -> List[int] | None:
        if files is None:
            return files
        for pos in files:
            if not (MIN_PHOTO_POSITION <= pos <= MAX_PHOTO_POSITION):
                raise ValueError("Invalid photo position")
        return files

    @field_validator("audio_files")
    @classmethod
    def validate_audio_files(
        cls,
        audio_files: List[int] | None,
    ) -> List[int] | None:
        if audio_files is None:
            return audio_files
        for value in audio_files:
            if value != -1:
                raise ValueError("Audio file positions must be -1")
        return audio_files


class PatchProfileInfo(BaseModel):
    base64_file: Base64File | None = None
    base64_audio_file: Base64AudioFile | None = None
    photo_assignments: PhotoAssignments | None = None
    name: str | None = Field(
        default=None,
        min_length=MIN_NAME_LEN,
        max_length=MAX_NAME_LEN,
    )
    about: str | None = Field(
        default=None,
        min_length=MIN_ABOUT_LEN,
        max_length=MAX_ABOUT_LEN,
    )
    gender: str | None = None
    orientation: str | None = None
    ethnicity: str | None = None
    location: str | None = None
    coordinates: Coordinates | None = None
    occupation: str | None = Field(default=None, min_length=1, max_length=64)
    education: str | None = Field(default=None, min_length=1, max_length=64)
    height: int | None = None
    body_type: str | None = None
    looking_for: List[LookingFor] | None = None
    smoking: str | None = None
    drinking: str | None = None
    drugs: str | None = None
    long_distance: str | None = None
    relationship_status: str | None = None
    has_kids: str | None = None
    wants_kids: str | None = None
    exercise: str | None = None
    religion: str | None = None
    star_sign: str | None = None
    units: str | None = None
    chats: str | None = None
    intros: str | None = None
    visitors: str | None = None
    hide_rude_intros: Literal['Yes', 'No'] | None = None
    add_hidden_words: HiddenWords | None = None
    remove_hidden_words: HiddenWords | None = None
    verification_level: str | None = None
    show_my_location: Literal[
        'Yes',
        'Country only',
        'No',
    ] | None = None
    show_my_online_status: str | None = None
    show_my_age: str | None = None
    show_my_looking_for: str | None = None
    hide_me_from_strangers: str | None = None
    browse_invisibly: str | None = None
    public_profile: str | None = None
    theme: Theme | None = None

    @model_validator(mode='after')
    def check_exactly_one(self) -> "PatchProfileInfo":
        if len(self.__pydantic_fields_set__) != 1:
            raise ValueError('Exactly one value must be set')

        [field_name] = self.__pydantic_fields_set__
        field_value = getattr(self, field_name)

        if field_value is None and field_name not in PATCH_PROFILE_INFO_NULLABLE_FIELDS:
            raise ValueError(f'Field {field_name} must not be None')

        return self

    @model_validator(mode='before')
    def strip_strs(cls, values: object) -> object:
        if not isinstance(values, dict):
            return values

        for key, val in values.items():
            values[key] = val.strip() if type(val) is str else val

        return values

    # The name/occupation/education rude checks need the async DB, so they run
    # in the handler (person.profileinfo.patch_profile_info), not here. The
    # `about` rude/spam checks below stay: they're pure and don't touch the DB.

    @field_validator('about')
    def about_must_not_be_rude(cls, value: str | None) -> str | None:
        if value is None:
            return value
        if profile.is_rude(value):
            raise ValueError('Too rude')
        return value

    @field_validator('about')
    def about_must_not_have_spam(cls, value: str | None) -> str | None:
        if value is None:
            return value
        if \
                has_url(value) or \
                detect_phone_numbers(value) or \
                has_solicitation(value):
            raise ValueError('Spam')
        return value

    class Config:
        arbitrary_types_allowed = True


class PostSearchFilter(BaseModel):
    class Age(BaseModel):
        min_age: int | None
        max_age: int | None

    class Height(BaseModel):
        min_height_cm: int | None
        max_height_cm: int | None

    class TwoWayFilters(BaseModel):
        gender: bool | None = None
        age: bool | None = None
        furthest_distance: bool | None = None
        orientation: bool | None = None
        relationship_status: bool | None = None
        looking_for: bool | None = None
        wants_kids: bool | None = None
        has_kids: bool | None = None
        has_a_profile_picture: bool | None = None
        drugs: bool | None = None
        long_distance: bool | None = None
        ethnicity: bool | None = None
        smoking: bool | None = None
        religion: bool | None = None
        drinking: bool | None = None
        height: bool | None = None
        body_type: bool | None = None
        exercise: bool | None = None
        star_sign: bool | None = None

    gender: List[str] | None = Field(default=None, min_length=1)
    orientation: List[str] | None = Field(default=None, min_length=1)
    ethnicity: List[str] | None = Field(default=None, min_length=1)
    age: Age | None = None
    furthest_distance: int | None = None
    same_country_only: bool | None = None
    height: Height | None = None
    body_type: List[str] | None = Field(default=None, min_length=1)
    has_a_profile_picture: List[str] | None = Field(default=None, min_length=1)
    looking_for: List[str] | None = Field(default=None, min_length=1)
    smoking: List[str] | None = Field(default=None, min_length=1)
    drinking: List[str] | None = Field(default=None, min_length=1)
    drugs: List[str] | None = Field(default=None, min_length=1)
    long_distance: List[str] | None = Field(default=None, min_length=1)
    relationship_status: List[str] | None = Field(default=None, min_length=1)
    has_kids: List[str] | None = Field(default=None, min_length=1)
    wants_kids: List[str] | None = Field(default=None, min_length=1)
    exercise: List[str] | None = Field(default=None, min_length=1)
    religion: List[str] | None = Field(default=None, min_length=1)
    star_sign: List[str] | None = Field(default=None, min_length=1)

    last_online: str | None = None

    sort_by: SortBy | None = None

    people_you_messaged: str | None = None
    people_you_skipped: str | None = None
    reply_rate: int | None = Field(default=None, ge=1, le=90)

    two_way_filters: TwoWayFilters | None = None

    @model_validator(mode='after')
    def check_exactly_one(self) -> "PostSearchFilter":
        if len(self.__pydantic_fields_set__) != 1:
            raise ValueError('Exactly one value must be set')

        [field_name] = self.__pydantic_fields_set__
        field_value = getattr(self, field_name)

        if field_name in ['furthest_distance', 'reply_rate']:
            pass
        elif field_value is None:
            raise ValueError(f'Field {field_name} must not be None')

        return self

    class Config:
        arbitrary_types_allowed = True


class PostSearchFilterAnswer(BaseModel):
    question_id: int
    answer: bool | None
    accept_unanswered: bool


class PostSpotifyAuthorize(BaseModel):
    redirect_target: RedirectTarget


class PostPaypalSubscribe(BaseModel):
    redirect_target: Literal['web', 'apex']
    plan_id: str


class PostPaypalWebhook(BaseModel):
    resource: PaypalSubscription | PaypalSale


class PostJoinClub(BaseModel):
    name: ClubName


class PostLeaveClub(BaseModel):
    name: ClubName


class PostAgeCheckClaim(BaseModel):
    claim_token: Annotated[str, StringConstraints(min_length=1, max_length=1000)]


class PostFeedback(BaseModel):
    message: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=10000),
    ]


class PostSatisfactionSurvey(BaseModel):
    moment: SatisfactionSurveyMoment


class PostSatisfactionSurveyAnswer(BaseModel):
    rating: int | None = Field(ge=1, le=5)


class PostSkip(BaseModel):
    report_reason: str | None = Field(
        default=None,
        min_length=1,
        max_length=10000,
    )
    delete_conversation: bool = False

    @field_validator('report_reason', mode='before')
    @classmethod
    def strip_report_reason(cls, value: str | None) -> str | None:
        if value is None:
            return value
        return value.strip()


class PostVerificationSelfie(BaseModel):
    base64_file: Base64File


class ValidDatetime(BaseModel):
    datetime: datetime

    @field_validator('datetime', mode='before')
    def _validate_iso8601(cls, v: object) -> object:
        """
        Allow None or anything `datetime.fromisoformat` can parse.
        Accept the common trailing ‘Z’ (UTC) designator as well.
        """
        if isinstance(v, datetime):
            return v
        if not isinstance(v, str):
            return v
        try:
            return datetime.fromisoformat(v.replace('Z', '+00:00'))
        except ValueError:
            raise ValueError('`datetime` must be an ISO-8601 datetime')

class RevenuecatBase(BaseModel):
    model_config = ConfigDict(extra='ignore')

class AppUserEvent(RevenuecatBase):
    type: Literal['INITIAL_PURCHASE', 'RENEWAL', 'EXPIRATION']
    app_user_id: str

class RevenuecatPayment(RevenuecatBase):
    type: Literal['INITIAL_PURCHASE', 'RENEWAL']
    environment: Literal['PRODUCTION']
    app_user_id: str
    transaction_id: str
    original_transaction_id: str
    product_id: str
    purchased_at_ms: int
    price_in_purchased_currency: Decimal = Field(gt=0)
    currency: str

class TransferEvent(RevenuecatBase):
    type: Literal['TRANSFER']
    transferred_to: List[str]
    transferred_from: List[str]

RevenuecatEvent = Annotated[
    Union[AppUserEvent, TransferEvent],
    Field(discriminator='type'),
]

class PostRevenuecat(BaseModel):
    model_config = ConfigDict(extra='ignore')

    api_version: str | None = None
    event: RevenuecatEvent | None = None
    payment: RevenuecatPayment | None = None
    # keep the raw payload for unknown types (or failed parses)
    raw_event: Dict[str, object] | None = None
    raw_event_error: str | None = None

    # one adapter reused for all validations
    _EVENT_ADAPTER: ClassVar[TypeAdapter[RevenuecatEvent]] = TypeAdapter(
        RevenuecatEvent)

    @model_validator(mode='before')
    @classmethod
    def _coerce_event(cls, values: Dict[str, object]) -> Dict[str, object]:
        ev = values.get('event')
        if isinstance(ev, dict):
            try:
                # Try to parse into one of the known discriminated variants
                values['event'] = cls._EVENT_ADAPTER.validate_python(ev)
            except ValidationError as e:
                # Unknown type or bad payload → stash and null out event
                values['raw_event'] = ev
                values['raw_event_error'] = str(e)
                values['event'] = None
            try:
                values['payment'] = RevenuecatPayment.model_validate(ev)
            except ValidationError:
                values['payment'] = None
        return values
