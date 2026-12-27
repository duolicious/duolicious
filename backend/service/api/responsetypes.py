from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, JsonValue, RootModel

import service.api.duotypes as t
from serviceshared.paypal import PaypalPlan as PaypalPlan
from serviceshared.spotify import SpotifyArtist

YesOrNo = Literal['Yes', 'No']

Timestamp = Annotated[str, Field(json_schema_extra={'format': 'date-time'})]


class SessionToken(BaseModel):
    session_token: str


class SessionTokenPendingOtp(SessionToken):
    otp_email: str


class Club(BaseModel):
    name: str
    count_members: int


class _SessionClubs(BaseModel):
    clubs: list[t.ClubItem]
    pending_club: Club | None


class FinishedOnboarding(_SessionClubs):
    person_id: int
    person_uuid: UUID
    name: str
    units: str


class Session(FinishedOnboarding):
    onboarded: bool
    has_gold: bool


class SignedIn(_SessionClubs):
    onboarded: bool
    person_id: int | None
    person_uuid: UUID | None
    name: str | None
    units: str | None
    has_gold: bool | None


class SocialSignedIn(SignedIn, SessionToken):
    pass


class UrlSlug(BaseModel):
    url_slug: str
    is_random: bool


class Location(BaseModel):
    location: str


class Question(BaseModel):
    id: int
    question: str
    topic: str
    count_yes: int
    count_no: int


class SearchFilterQuestion(BaseModel):
    question_id: int
    question: str
    topic: str
    answer: bool | None
    accept_unanswered: bool


class SearchFilterAnswers(BaseModel):
    answer: list[SearchFilterQuestion]


class SearchFilters(SearchFilterAnswers):
    gender: list[str]
    orientation: list[str]
    ethnicity: list[str]
    age: t.PostSearchFilter.Age
    furthest_distance: int | None
    same_country_only: bool
    last_online: str
    height: t.PostSearchFilter.Height
    body_type: list[str]
    has_a_profile_picture: list[YesOrNo]
    looking_for: list[str]
    smoking: list[str]
    drinking: list[str]
    drugs: list[str]
    long_distance: list[str]
    relationship_status: list[str]
    has_kids: list[str]
    wants_kids: list[str]
    exercise: list[str]
    religion: list[str]
    star_sign: list[str]
    people_you_messaged: YesOrNo
    people_you_skipped: YesOrNo
    reply_rate: int | None
    sort_by: t.SortBy
    two_way_filters: t.PostSearchFilter.TwoWayFilters


class _SearchResult(BaseModel):
    name: str
    age: int | None
    verified: bool
    match_percentage: int
    person_messaged_prospect: bool
    prospect_messaged_person: bool
    verification_required_to_view: Literal['basics', 'photos'] | None
    profile_photo_uuid: str | None
    profile_photo_blurhash: str | None


class SearchResult(_SearchResult):
    prospect_person_id: int | None
    prospect_uuid: UUID | None
    url_slug: str | None


class PublicSearchResult(_SearchResult):
    prospect_person_id: int
    prospect_uuid: UUID
    url_slug: str


class PhotoGeometry(BaseModel):
    width: int
    height: int
    crop_top: int
    crop_left: int


class ProspectProfile(BaseModel):
    person_id: int
    person_uuid: UUID
    name: str
    url_slug: str
    age: int | None
    location: str | None
    about: str
    photo_uuids: list[str]
    photo_extra_exts: list[list[str]]
    photo_blurhashes: list[str]
    photo_verifications: list[bool]
    photo_geometries: list[PhotoGeometry | None]
    audio_bio_uuid: str | None
    match_percentage: int | None
    count_answers: int
    is_skipped: bool
    seconds_since_last_online: int | None
    seconds_since_sign_up: int
    gets_reply_percentage: float | None
    gives_reply_percentage: float | None
    flair: list[str]
    occupation: str | None
    education: str | None
    height_cm: int | None
    gender: str | None
    orientation: str | None
    ethnicity: str | None
    body_type: str | None
    looking_for: list[t.LookingFor]
    smoking: str | None
    drinking: str | None
    drugs: str | None
    long_distance: str | None
    relationship_status: str | None
    has_kids: str | None
    wants_kids: str | None
    exercise: str | None
    religion: str | None
    star_sign: str | None
    gender_preference: list[str]
    age_preference: t.PostSearchFilter.Age | None
    show_my_looking_for: YesOrNo
    mutual_clubs: list[str]
    other_clubs: list[str]
    spotify_artists: list[SpotifyArtist]
    verified_age: bool
    verified_gender: bool
    verified_ethnicity: bool
    theme: t.Theme
    similar_profiles: (
        list[SearchResult] | list[PublicSearchResult] | None) = None


class ConversationProspect(BaseModel):
    is_available: bool
    person_uuid: UUID
    name: str
    url_slug: str
    photo_uuid: str | None
    photo_blurhash: str | None
    is_skipped: bool
    viewer_photo_uuid: str | None
    viewer_photo_blurhash: str | None
    match_percentage: int


class ComparedTrait(BaseModel):
    trait_name: str
    trait_min_label: str | None
    trait_max_label: str | None
    trait_description: str
    person_percentage: int | None
    prospect_name: str
    prospect_percentage: int | None


class ComparedAnswer(BaseModel):
    question_id: int
    question: str
    topic: str
    prospect_name: str
    prospect_answer: bool
    person_answer: bool | None
    person_public_: bool | None


class DeletedAccount(BaseModel):
    person_id: int
    person_uuid: UUID


class SubscriptionStatus(BaseModel):
    can_cancel: bool
    paid_until: Timestamp | None


class ProfileInfo(BaseModel):
    photo: dict[str, str] | None
    photo_extra_exts: dict[str, list[str]] | None
    photo_blurhash: dict[str, str] | None
    photo_verification: dict[str, bool] | None
    audio_bio_max_seconds: int
    audio_bio: str | None
    name: str
    url_slug: str
    about: str
    gender: str
    orientation: str
    ethnicity: str
    location: str
    occupation: str | None
    education: str | None
    height: int | None
    body_type: str = Field(alias='body type')
    looking_for: list[t.LookingFor] = Field(alias='looking for')
    smoking: str
    drinking: str
    drugs: str
    long_distance: str = Field(alias='long distance')
    relationship_status: str = Field(alias='relationship status')
    has_kids: str = Field(alias='has kids')
    wants_kids: str = Field(alias='wants kids')
    exercise: str
    religion: str
    star_sign: str = Field(alias='star sign')
    clubs: list[Club]
    spotify_artists: list[SpotifyArtist]
    spotify_connected: bool
    spotify_artists_synced: bool
    spotify_tester: bool
    units: str
    chats: str
    intros: str
    visitors: str
    verification_level: str = Field(alias='verification level')
    public_profile: YesOrNo = Field(alias='public profile')
    show_my_location: Literal['Yes', 'Country only', 'No'] = Field(
        alias='show my location')
    show_my_online_status: YesOrNo = Field(alias='show my online status')
    show_my_age: YesOrNo = Field(alias='show my age')
    show_my_looking_for: YesOrNo = Field(alias='show my looking for')
    hide_me_from_strangers: YesOrNo = Field(alias='hide me from strangers')
    browse_invisibly: YesOrNo = Field(alias='browse invisibly')
    verified_gender: bool
    verified_age: bool
    verified_ethnicity: bool
    theme: t.Theme
    flair: list[str]
    paypal_subscription: SubscriptionStatus | None


class LabelCount(BaseModel):
    label: str
    count: int


class ClubDemographics(BaseModel):
    gender: list[LabelCount]
    orientation: list[LabelCount]
    ethnicity: list[LabelCount]
    religion: list[LabelCount]
    relationship_status: list[LabelCount]
    age_buckets: list[LabelCount]


class ClubLifestyle(BaseModel):
    drinking: list[LabelCount]
    smoking: list[LabelCount]
    drugs: list[LabelCount]
    exercise: list[LabelCount]
    has_kids: list[LabelCount]
    wants_kids: list[LabelCount]


class ClubTrait(BaseModel):
    trait: str
    min_label: str | None
    max_label: str | None
    score: int | None


class ClubTopAnswer(BaseModel):
    question: str
    club_agree_pct: int
    platform_agree_pct: int


class ClubPage(BaseModel):
    name: str
    member_count: int
    demographics: ClubDemographics
    lifestyle: ClubLifestyle
    personality: list[ClubTrait]
    description: str | None
    top_answers: list[ClubTopAnswer]
    related_clubs: list[Club]


class ClubMember(BaseModel):
    person_uuid: UUID
    url_slug: str
    name: str
    age: int | None
    gender: str
    location: str | None
    is_verified: bool
    match_percentage: int
    verification_required_to_view: Literal['basics', 'photos'] | None
    photo_uuid: str | None
    photo_blurhash: str | None


class ClubCard(BaseModel):
    count_members: int
    related_clubs: list[Club]
    members: list[ClubMember]


class SuggestedClubs(BaseModel):
    suggested_clubs: list[Club] | None


class SpotifyAuthorization(BaseModel):
    authorize_url: str


class _FeedItem(BaseModel):
    person_uuid: UUID
    url_slug: str
    name: str
    age: int | None
    gender: str
    location: str | None
    photo_uuid: str | None
    photo_blurhash: str | None
    is_verified: bool
    match_percentage: int
    flair: list[str]
    time: Timestamp
    online_time: Timestamp
    came_online_time: Timestamp


class JoinedFeedItem(_FeedItem):
    type: Literal['joined']


class PhotoFeedItem(_FeedItem):
    type: Literal['added-photo', 'recently-online-with-photo']
    added_photo_uuid: str
    added_photo_blurhash: str
    added_photo_extra_exts: list[str]
    added_photo_geometry: PhotoGeometry | None = None


class VoiceBioFeedItem(_FeedItem):
    type: Literal['added-voice-bio', 'recently-online-with-voice-bio']
    added_audio_uuid: str


class BioFeedItem(_FeedItem):
    type: Literal['updated-bio', 'recently-online-with-bio']
    added_text: str
    body_color: str
    background_color: str


class FeedMember(BaseModel):
    person_uuid: UUID
    url_slug: str
    photo_uuid: str
    photo_blurhash: str


class FeedViewer(BaseModel):
    person_uuid: UUID
    url_slug: str
    photo_uuid: str | None
    photo_blurhash: str | None


class FeedQuestionViewer(FeedViewer):
    answer: bool | None
    public_: bool | None


class ClubFeedItem(_FeedItem):
    type: Literal['joined-club']
    joined_club_name: str
    club_count_members: int
    club_sample_members: list[FeedMember]
    club_viewer: FeedViewer


class QuestionFeedItem(_FeedItem):
    type: Literal['answered-question']
    answered_question_id: int
    question_text: str
    question_topic: str
    question_count_yes: int
    question_count_no: int
    question_yes_members: list[FeedMember]
    question_no_members: list[FeedMember]
    question_subject_answer: bool | None
    question_viewer: FeedQuestionViewer


class FeedItem(RootModel[Annotated[
    JoinedFeedItem
    | PhotoFeedItem
    | VoiceBioFeedItem
    | BioFeedItem
    | ClubFeedItem
    | QuestionFeedItem,
    Field(discriminator='type'),
]]):
    pass


class Verification(BaseModel):
    verified_gender: bool
    verified_age: bool
    verified_ethnicity: bool
    verified_photos: dict[str, bool] | None
    status: Literal[
        'uploading-photo',
        'queued',
        'running',
        'success',
        'failure',
        'age-check',
    ] | None
    message: str | None


class VerificationProgress(BaseModel):
    status: Literal['queued', 'failure', 'age-check']
    message: str


class LivenessCredentials(BaseModel):
    access_key_id: str
    secret_access_key: str
    session_token: str
    expiration: Timestamp


class LivenessSession(BaseModel):
    session_id: str
    region: str
    credentials: LivenessCredentials


class AgeCheck(BaseModel):
    country_code: str | None
    subdivision_code: str | None
    date_of_birth: date
    email: str
    challenge_id: str | None


class ClubStats(BaseModel):
    num_active_users: int


class Stats(ClubStats):
    num_sign_ups: int | None
    num_answers: int | None
    gender_ratio: float | None
    non_binary_percentage: float | None
    gay_percentage: float | None
    lesbian_percentage: float | None
    median_age: int | None
    age_buckets: list[LabelCount]


class ExportDataToken(BaseModel):
    token: UUID


class ExportedData(BaseModel):
    raw_data: dict[str, JsonValue]
    search_filters: SearchFilters


class RevenuecatResult(BaseModel):
    all_uuids: list[str]
    updated_uuids: list[str]
    ignored_uuids: list[str]


class PaypalApproval(BaseModel):
    approve_url: str


class PaypalWebhookResult(BaseModel):
    ignored: bool
