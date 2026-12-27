"""The API service's HTTP routes.

Each `@app.<method>` handler is a thin adapter: it pulls typed inputs and the
authenticated session off the request, delegates to a business module
(`person`, `search`, `qanda`, ...), and returns a plain value that `DuoRoute`
renders into a `Response`. The `app` itself (middleware, auth, rate limiting,
lifespan) is assembled in `service.api.asgi`; database bootstrap/migration lives
in `service.api.bootstrap`.
"""

import json
import time
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID
from urllib.parse import parse_qsl

from fastapi import Body, Depends, Path as FastApiPath, Query, WebSocket
from starlette.requests import Request
from starlette.responses import RedirectResponse

import service.api.duotypes as t
import service.api.responsetypes as r
from service.api import agecheck
from service.api import facecheck
from service.api import location
from service.api import feedback
from service.api import person
from service.api.person import profileinfo
from service.api import qanda
from service.api import satisfactionsurvey
from service.api import search
from serviceshared.antiabuse.lodgereport import (
    claimed_violations,
    skip,
    skip_and_report,
)
from service.api.auth import apple_oauth, discord_oauth, spotify_oauth
from service.api.gold import paypal, revenuecat
from service.api.qanda import question
from service.api.asgi import app
from service.api.auth.bearer import session
from service.api.ratelimit import (
    auth_rate_limit,
    client_ip,
    default_limits,
    check_otp_send_limits,
    ip_rate_limit,
    account_rate_limit,
    ip_and_account_rate_limit,
    check_ip_and_account,
    search_rate_limit,
    report_rate_limit,
    verify_rate_limit,
    export_data_rate_limit,
)
from service.api.routing import rate_limit_exempt
from service.api.chat import process_websocket_messages
from serviceshared.util.coerce import string

def get_ttl_hash(seconds: int = 10) -> int:
    """Return a value that stays constant within each `seconds`-long window, so
    a `@lru_cache`d function keyed on it recomputes at most once per window."""
    return round(time.time() / seconds)

@app.post('/request-otp', response_model=r.SessionToken)
async def post_request_otp(
    request: Request,
    req: t.PostRequestOtp,
) -> object:
    """Email someone a one-time password, whether or not they have an account.
    The session token returned works once `/check-otp` accepts the password."""
    await check_otp_send_limits(request, req.email)
    return await person.post_request_otp(req, client_ip(request))

@app.post('/experiment-exposure')
async def post_experiment_exposure(
    request: Request,
    req: t.PostExperimentExposure,
) -> None:
    """Record which variant of an experiment a website visitor saw."""
    await person.post_experiment_exposure(req, client_ip(request))

@app.post('/resend-otp', response_model=None)
async def post_resend_otp(
    request: Request,
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=False,
    )),
) -> object:
    """Email another one-time password for this session."""
    await check_otp_send_limits(request, s.email)
    return await person.post_resend_otp(s, client_ip(request))

@app.post('/check-otp', response_model=r.SignedIn)
async def post_check_otp(
    request: Request,
    req: t.PostCheckOtp,
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=False,
    )),
    _limited: None = Depends(ip_and_account_rate_limit(
        auth_rate_limit,
        scope='check_otp',
    )),
) -> object:
    """Finish signing in with the one-time password. `onboarded` is false for
    new members, who have no `person_id` until `/finish-onboarding`."""
    return await person.post_check_otp(req, s, client_ip(request))

@app.post(
    '/sign-in-with-google',
    response_model=r.SocialSignedIn | r.SessionTokenPendingOtp,
)
async def post_sign_in_with_google(
    request: Request,
    req: t.PostSignInWithGoogle,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='social_sign_in',
    )),
) -> object:
    """Sign in or up with a Google ID token. If the response has an
    `otp_email`, no one is signed in yet: call `/resend-otp`, then
    `/check-otp`."""
    return await person.post_sign_in_with_google(req, client_ip(request))

@app.post(
    '/sign-in-with-apple',
    response_model=r.SocialSignedIn | r.SessionTokenPendingOtp,
)
async def post_sign_in_with_apple(
    request: Request,
    req: t.PostSignInWithApple,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='social_sign_in',
    )),
) -> object:
    """Sign in or up with an Apple identity token. If the response has an
    `otp_email`, no one is signed in yet: call `/resend-otp`, then
    `/check-otp`."""
    return await person.post_sign_in_with_apple(req, client_ip(request))

# Apple Sign-In web/Android OAuth callback. This remains unauthenticated:
# Apple POSTs a form body here, which we convert into a redirect response for
# the client-controlled return URL. See `auth/apple_oauth.py` for the rationale.
#
# This is on its own scope so it doesn't double-bill against
# `social_sign_in`: a single web/Android Apple sign-in hits this
# callback *and* /sign-in-with-apple, and we want the per-day budget
# to be "one sign-in = one slot" not "two slots".
@app.post('/auth/apple/callback', response_model=None, status_code=302)
async def post_auth_apple_callback(
    request: Request,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='apple_oauth_callback',
    )),
) -> object:
    """Where Apple posts its form (`id_token`, `state` and `error`) after
    someone signs in on the web or Android. Redirects to the app."""
    raw_body = await request.body()
    form = dict(parse_qsl(
        raw_body.decode('utf-8', 'ignore'),
        keep_blank_values=True,
    ))
    return apple_oauth.handle_callback(
        id_token=form.get('id_token') or '',
        state=form.get('state') or '',
        error=form.get('error'),
    )

@app.post(
    '/sign-in-with-discord',
    response_model=r.SocialSignedIn | r.SessionTokenPendingOtp,
)
async def post_sign_in_with_discord(
    request: Request,
    req: t.PostSignInWithDiscord,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='social_sign_in',
    )),
) -> object:
    """Sign in or up with a Discord authorization code. If the response has an
    `otp_email`, no one is signed in yet: call `/resend-otp`, then
    `/check-otp`."""
    return await person.post_sign_in_with_discord(req, client_ip(request))

@app.get('/auth/discord/authorize', status_code=302)
async def get_auth_discord_authorize(
    q: Annotated[t.GetDiscordAuthorize, Query()],
) -> RedirectResponse:
    """Redirects to Discord's sign-in page."""
    return discord_oauth.authorize_redirect(q)

@app.get('/auth/discord/callback', response_model=None, status_code=302)
async def get_auth_discord_callback(
    q: Annotated[t.GetDiscordCallback, Query()],
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='discord_oauth_callback',
    )),
) -> object:
    """Where Discord sends people after they sign in. Redirects to the app."""
    return discord_oauth.handle_callback(q)

@app.post('/sign-out')
async def post_sign_out(
    s: t.SessionInfo = Depends(session(expected_onboarding_status=None)),
) -> None:
    """End this session."""
    await person.post_sign_out(s)

@app.post('/check-session-token', response_model=r.Session)
async def post_check_session_token(
    s: t.SessionInfo = Depends(session(expected_onboarding_status=None)),
) -> object:
    """Who this session belongs to."""
    return await person.post_check_session_token(s)

@app.get('/search-locations', response_model=list[str])
async def get_search_locations(
    q: str = '',
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=None,
    )),
) -> object:
    """Find places by name, to use as a `location`."""
    return await location.get_search_locations(q)

@app.get('/reverse-geocode', response_model=r.Location)
async def get_reverse_geocode(
    q: Annotated[t.Coordinates, Query()],
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=None,
    )),
) -> object:
    """The nearest known place to some coordinates."""
    return await location.get_reverse_geocode(q.lat, q.lon)

@app.patch('/onboardee-info', response_model=r.UrlSlug)
async def patch_onboardee_info(
    req: t.PatchOnboardeeInfo,
    s: t.SessionInfo = Depends(session(expected_onboarding_status=False)),
    _account_limited: None = Depends(account_rate_limit(default_limits)),
) -> object:
    """Set one field of a new member's profile. Send exactly one. Only `name`
    returns a body: the URL slug it reserved."""
    return await person.patch_onboardee_info(req, s)

@app.post('/finish-onboarding', response_model=r.FinishedOnboarding)
async def post_finish_onboarding(
    req: t.PostFinishOnboarding = t.PostFinishOnboarding(),
    s: t.SessionInfo = Depends(session(expected_onboarding_status=False)),
) -> object:
    """Create a new member's account from their `/onboardee-info`."""
    return await person.post_finish_onboarding(s, req)

@app.get('/next-questions', response_model=list[r.Question])
async def get_next_questions(
    n: int = 10,
    o: int = 0,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Questions this member hasn't answered or skipped."""
    return await question.get_next_questions(s, n, o)

@app.get('/public-next-questions', response_model=list[r.Question])
async def get_public_next_questions(n: int = 10, o: int = 0) -> object:
    """Questions for people who aren't signed in."""
    return await question.get_public_next_questions(n, o)

@app.post('/answer', response_model=None)
async def post_answer(
    req: t.PostAnswer,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Answer a question, or skip it with a null `answer`."""
    return await qanda.post_answer(req, s)

@app.delete('/answer', response_model=None)
async def delete_answer(
    req: t.DeleteAnswer,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Delete an answer."""
    return await qanda.delete_answer(req, s)

@app.get('/search', response_model=list[r.SearchResult])
async def get_search(
    request: Request,
    q: Annotated[t.SearchQuery, Query()],
    s: t.SessionInfo = Depends(session())
) -> object:
    """People who match this member's search filters. `o=0` starts a new search
    and higher offsets page through it. Without `o`, returns the best matches
    instead: from a new search if `n` is given, and from the last one if not.
    `club` also changes the club filter."""
    lowerClub = None if q.club is None else q.club.lower().strip()

    club = (
        None if lowerClub is None
        else search.ClubHttpArg(lowerClub if lowerClub != '\0' else None)
    )

    search_type = search.get_search_type(q)

    scope = json.dumps([search_type, lowerClub])

    if search_type in ('uncached-search', 'quiz-refresh'):
        await check_ip_and_account(request, search_rate_limit, scope=scope)

    return await search.get_search(s=s, q=q, club=club)

@app.get('/public-search', response_model=list[r.PublicSearchResult])
async def get_public_search(q: Annotated[t.PublicSearchQuery, Query()]) -> object:
    """Search the profiles that people who aren't signed in can see. `answers`
    and `gender` are JSON."""
    return await search.get_public_search(q)

@app.get('/health', response_model=str)
@rate_limit_exempt
async def get_health() -> object:
    """Whether the API is up."""
    return 'status: ok'

@app.get(
    '/prospect-profile/{prospect_handle}',
    response_model=r.ProspectProfile,
)
async def get_prospect_profile(
    prospect_handle: str,
    q: Annotated[t.ProspectProfileQuery, Query()],
    s: t.SessionInfo | None = Depends(session(optional=True)),
) -> object:
    """A member's profile, by UUID or URL slug. Without a session, only public
    profiles are found. With one, this counts as a visit. `similar_profiles`
    can be true, or JSON answers to match against, and is left out of the
    response unless requested."""
    return await person.get_prospect_profile(s, prospect_handle, q)

@app.get(
    '/conversation-prospect/{prospect_handle}',
    response_model=r.ConversationProspect,
)
async def get_conversation_prospect(
    prospect_handle: str,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """What the top of a conversation shows about the other member, by UUID or
    URL slug. Doesn't count as a visit."""
    return await person.get_conversation_prospect(s, prospect_handle)

@app.post('/skip/by-uuid/{prospect_uuid}')
async def post_skip_by_uuid(
    request: Request,
    prospect_uuid: str,
    req: t.PostSkip = Body(default_factory=t.PostSkip),
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Skip a member. Can also report them and delete the conversation."""
    person_uuid = string(s.person_uuid, 'person_uuid')

    if req.report_reason:
        await check_ip_and_account(request, report_rate_limit, scope="report")

        await skip_and_report(
            subject_uuid=person_uuid,
            object_uuid=prospect_uuid,
            reason=req.report_reason,
            source='member report',
            violations=claimed_violations(req.report_reason),
            should_delete_conversation=req.delete_conversation,
        )
    else:
        await skip(person_uuid, prospect_uuid, req.delete_conversation)

@app.post('/feedback', response_model=None)
async def post_feedback(
    request: Request,
    req: t.PostFeedback,
    s: t.SessionInfo = Depends(session()),
) -> tuple[str, int] | None:
    """Email feedback to the support address."""
    await check_ip_and_account(request, report_rate_limit, scope="feedback")
    return await feedback.post_feedback(req, s)

@app.post('/satisfaction-survey')
async def post_satisfaction_survey(
    req: t.PostSatisfactionSurvey,
    s: t.SessionInfo = Depends(session()),
) -> bool:
    """Whether to ask this member to rate the app at this moment."""
    return await satisfactionsurvey.post_satisfaction_survey(req, s)

@app.post('/satisfaction-survey/answer')
async def post_satisfaction_survey_answer(
    req: t.PostSatisfactionSurveyAnswer,
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Rate the app, or dismiss the survey with a null `rating`."""
    await satisfactionsurvey.post_satisfaction_survey_answer(req, s)

@app.post('/unskip/by-uuid/{prospect_uuid}')
async def post_unskip_by_uuid(
    prospect_uuid: str,
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Undo skipping a member."""
    await person.post_unskip_by_uuid(s, prospect_uuid)

@app.post('/delete-conversation/by-uuid/{prospect_uuid}')
async def post_delete_conversation_by_uuid(
    prospect_uuid: str,
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Remove the conversation with a member from this member's inbox."""
    await person.post_delete_conversation_by_uuid(s, prospect_uuid)

@app.get(
    '/compare-personalities/{prospect_person_id:int}/{topic}',
    response_model=list[r.ComparedTrait],
)
async def get_compare_personalities(
    prospect_person_id: int,
    topic: str = FastApiPath(pattern='^(mbti|big5|attachment|politics|other)$'),
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Two people's personality traits side by side. A percentage is null for
    people with too few answers."""
    return await person.get_compare_personalities(s, prospect_person_id, topic)

@app.get(
    '/compare-answers/{prospect_person_id:int}',
    response_model=list[r.ComparedAnswer],
)
async def get_compare_answers(
    prospect_person_id: int,
    agreement: Literal['all', 'agree', 'disagree', 'unanswered'],
    topic: Literal['all', 'values', 'sex', 'interpersonal', 'other'],
    n: int = 10,
    o: int = 0,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Another member's public answers beside this member's own."""
    return await person.get_compare_answers(
        s, prospect_person_id, agreement, topic, n, o)

@app.delete('/account', response_model=list[r.DeletedAccount])
async def delete_account(
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Permanently delete this account."""
    return await person.delete_or_ban_account(s=s)

@app.post('/deactivate')
async def post_deactivate(
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Hide this account and sign it out everywhere. Signing in again brings it
    back."""
    await person.post_deactivate(s=s)

@app.get('/profile-info', response_model=r.ProfileInfo)
async def get_profile_info(
    s: t.SessionInfo = Depends(session()),
) -> object:
    """This member's own profile and settings. The photo objects are keyed by
    position."""
    return await profileinfo.get_profile_info(s)

@app.delete('/profile-info')
async def delete_profile_info(
    req: t.DeleteProfileInfo,
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Delete photos or the voice bio, by position."""
    await profileinfo.delete_profile_info(req, s)

@app.patch('/profile-info', response_model=r.UrlSlug)
async def patch_profile_info(
    req: t.PatchProfileInfo,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Change one field of this member's profile or settings. Send exactly one.
    Only `name` returns a body: the new URL slug. Some fields need Gold."""
    return await profileinfo.patch_profile_info(req, s)

@app.get('/search-filters', response_model=r.SearchFilters)
async def get_search_filters(
    s: t.SessionInfo = Depends(session()),
) -> object:
    """This member's search filters."""
    return await person.get_search_filters(s)

@app.post('/search-filter', response_model=None)
async def post_search_filter(
    req: t.PostSearchFilter,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Change one search filter. Send exactly one."""
    return await person.post_search_filter(req, s)

@app.get(
    '/search-filter-questions',
    response_model=list[r.SearchFilterQuestion],
)
async def get_search_filter_questions(
    q: str = '',
    n: int = 10,
    o: int = 0,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Questions to filter searches by, with this member's filter on each. The
    closest matches to `q` come first."""
    return await question.get_search_filter_questions(s, q, n, o)

@app.post('/search-filter-answer', response_model=r.SearchFilterAnswers)
async def post_search_filter_answer(
    req: t.PostSearchFilterAnswer,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Only find people who gave this answer, or remove the filter with a null
    `answer`. Returns every answer filter left."""
    return await person.post_search_filter_answer(req, s)

@app.get('/search-clubs', response_model=list[r.Club])
async def get_search_clubs(
    q: str = '',
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Find clubs this member hasn't joined. Without `q`, suggests some."""
    return await person.get_search_clubs(s, q)

@app.get('/search-public-clubs', response_model=list[r.Club])
async def get_search_public_clubs(q: str = '') -> object:
    """Find clubs without signing in. Without `q`, returns the largest."""
    return await person.get_search_clubs(None, q)

@app.get('/club/{name:path}', response_model=r.ClubPage)
async def get_club(name: str) -> object:
    """A club's public page. Small clubs don't have one."""
    result = await person.get_club(
        name=name,
        ttl_hash=get_ttl_hash(seconds=300))
    if result is None:
        return '', 404
    return result

@app.get('/club-card', response_model=r.ClubCard)
async def get_club_card(
    q: Annotated[t.ClubCardQuery, Query()],
    s: t.SessionInfo = Depends(session()),
) -> object:
    """A club's size, related clubs and some of its members."""
    return await person.get_club_card(s, q)

@app.post('/join-club', response_model=r.SuggestedClubs)
async def post_join_club(
    req: t.PostJoinClub,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Join a club, creating it if nobody has. `suggested_clubs` is null until
    this member is in enough clubs to base suggestions on."""
    return await person.post_join_club(req, s)

@app.post('/leave-club', response_model=r.SuggestedClubs)
async def post_leave_club(
    req: t.PostLeaveClub,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Leave a club. `suggested_clubs` is the same as in `/join-club`."""
    return await person.post_leave_club(req, s)

@app.post('/spotify/authorize', response_model=r.SpotifyAuthorization)
async def post_spotify_authorize(
    req: t.PostSpotifyAuthorize,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Get a link to Spotify's sign-in page."""
    return await person.post_spotify_authorize(req, s)

@app.get('/spotify/callback', response_model=None, status_code=302)
async def get_spotify_callback(
    code: str = '',
    state: str = '',
    error: str | None = None,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='spotify_oauth_callback',
    )),
) -> object:
    """Where Spotify sends people after they connect their account. Redirects
    to the app."""
    return await spotify_oauth.handle_callback(
        code=code, state=state, error=error)

@app.post('/disconnect-spotify')
async def post_disconnect_spotify(
    s: t.SessionInfo = Depends(session()),
) -> None:
    """Remove Spotify from this member's profile."""
    await person.post_disconnect_spotify(s)

@app.get('/update-notifications', response_model=str)
async def get_update_notifications(
    type: t.NotificationType,
    token: str = '',
    frequency: str = '',
) -> object:
    """Change how often to email someone, using a link from such an email."""
    return await person.get_update_notifications(token, type, frequency)

@app.post('/unsubscribe', response_model=None)
async def post_unsubscribe(token: str) -> object:
    """Turn off someone's notifications, using a token from their email."""
    return await person.post_unsubscribe(token)

@app.get('/feed-v2', response_model=list[r.FeedItem])
async def get_feed_v2(
    before: datetime,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Recent activity from other members, most recently online first. To get
    the next page, set `before` to the last item's `came_online_time`."""
    return await search.get_feed_v2(s=s, before=before)

@app.post('/verification-selfie', response_model=None)
async def post_verification_selfie(
    req: t.PostVerificationSelfie,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Upload a selfie to get verified with. Call `/verify` next."""
    return await person.post_verification_selfie(req, s)

@app.post('/verify')
async def post_verify(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="verify",
    )),
) -> None:
    """Queue the uploaded selfie for checking."""
    await person.post_verify(s)

@app.get('/check-verification', response_model=r.Verification)
async def get_check_verification(
    s: t.SessionInfo = Depends(session()),
) -> object:
    """What's verified about this member, and how their latest check went."""
    return await person.get_check_verification(s)

@app.post('/liveness-session', response_model=r.LivenessSession)
async def post_liveness_session(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="liveness",
    )),
) -> object:
    """Start an Amazon Rekognition face check."""
    return await facecheck.post_liveness_session(s)

@app.post(
    '/liveness-session/{session_id}/verify',
    response_model=r.VerificationProgress,
)
async def post_liveness_verify(
    session_id: str = FastApiPath(pattern='^[0-9a-f-]{36}$'),
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Finish a face check and queue its photo for checking."""
    return await facecheck.post_liveness_verify(s, session_id)

@app.post('/age-check', response_model=r.AgeCheck | r.VerificationProgress)
async def post_age_check(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="age-check",
    )),
) -> object:
    """What the app needs to start this member's age check, or its result if
    they've finished it."""
    return await agecheck.post_age_check(s)

@app.post('/age-check/claim', response_model=None)
async def post_age_check_claim(
    req: t.PostAgeCheckClaim,
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="age-check-claim",
    )),
) -> object:
    """Link the age check the app started to this member."""
    return await agecheck.post_age_check_claim(s, req)

@app.post('/age-check/finish', response_model=r.VerificationProgress)
async def post_age_check_finish(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="age-check-finish",
    )),
) -> object:
    """The result of this member's age check. `status` stays `age-check` until
    they finish it."""
    return await agecheck.post_age_check_finish(s)

@app.get('/stats', response_model=r.Stats | r.ClubStats)
async def get_stats(
    club_name: str | None = Query(default=None, alias='club-name'),
) -> object:
    """Statistics about all members. With `club-name`, just that club's
    size."""
    return await person.get_stats(club_name)

@app.get('/admin/ban-link/{token}', response_model=str)
async def get_admin_ban_link(
    token: str,
) -> object:
    """Ask a moderator to confirm a ban."""
    return await person.get_admin_ban_link(token)

@app.get('/admin/ban/{token}', response_model=str)
async def get_admin_ban(
    token: str,
) -> object:
    """Ban the member a moderator got a report about."""
    return await person.get_admin_ban(token)

@app.get('/admin/shadow-ban-link/{token}', response_model=str)
async def get_admin_shadow_ban_link(
    token: UUID,
) -> object:
    """Ask a moderator to confirm a shadow ban."""
    return await person.get_admin_confirmation_link(token, 'shadow-ban')

@app.get('/admin/shadow-ban/{token}', response_model=str)
async def get_admin_shadow_ban(
    token: UUID,
) -> object:
    """Shadow-ban the member a moderator got a report about."""
    return await person.get_admin_shadow_ban(token)

@app.get('/admin/mark-safe-link/{token}', response_model=str)
async def get_admin_mark_safe_link(
    token: UUID,
) -> object:
    """Ask a moderator to confirm that a member is safe."""
    return await person.get_admin_confirmation_link(token, 'mark-safe')

@app.get('/admin/mark-safe/{token}', response_model=str)
async def get_admin_mark_safe(
    token: UUID,
) -> object:
    """Mark the member a moderator got a report about as safe."""
    return await person.get_admin_mark_safe(token)

@app.get('/admin/delete-photo-link/{token}', response_model=str)
async def get_admin_delete_photo_link(
    token: str,
) -> object:
    """Ask a moderator to confirm deleting a photo."""
    return await person.get_admin_delete_photo_link(token)

@app.get('/admin/delete-photo/{token}', response_model=str)
async def get_admin_delete_photo(
    token: str,
) -> object:
    """Delete the photo a moderator got a report about."""
    return await person.get_admin_delete_photo(token)

@app.get('/export-data-token', response_model=r.ExportDataToken)
async def get_export_data_token(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        export_data_rate_limit,
        scope="export_data_token",
    )),
) -> object:
    """Get a token for `/export-data`. It works once, within ten minutes."""
    return await person.get_export_data_token(s=s)

@app.get('/export-data/{token}', response_model=r.ExportedData)
async def get_export_data(token: UUID) -> object:
    """Download a member's data."""
    return await person.get_export_data(token=token)

@app.post('/revenuecat', response_model=r.RevenuecatResult)
async def post_revenuecat(request: Request, req: t.PostRevenuecat) -> object:
    """RevenueCat's webhook, which keeps Gold in step with app store purchases.
    It has its own bearer token."""
    return await revenuecat.post_revenuecat(req, request)

@app.get('/paypal/plans', response_model=list[r.PaypalPlan])
async def get_paypal_plans() -> object:
    """The Gold plans on sale through PayPal."""
    return await paypal.get_plans()

@app.post('/paypal/subscribe', response_model=r.PaypalApproval)
async def post_paypal_subscribe(
    req: t.PostPaypalSubscribe,
    s: t.SessionInfo = Depends(session()),
) -> object:
    """Start a subscription. It begins once the member approves it at
    `approve_url`."""
    return await paypal.post_subscribe(req, s)

@app.get('/paypal/return/{target}', response_model=None, status_code=302)
async def get_paypal_return(
    target: str = FastApiPath(pattern='^(web|apex)$'),
    subscription_id: str = '',
) -> object:
    """Where PayPal sends people after they approve or cancel a subscription.
    Redirects to the app."""
    return await paypal.get_return(target, subscription_id)

@app.post('/paypal/cancel', response_model=None)
async def post_paypal_cancel(s: t.SessionInfo = Depends(session())) -> object:
    """Stop this member's subscription from renewing."""
    return await paypal.post_cancel(s)

@app.post('/paypal/webhook', response_model=r.PaypalWebhookResult)
async def post_paypal_webhook(request: Request, req: t.PostPaypalWebhook) -> object:
    """PayPal's webhook, which keeps Gold in step with subscriptions."""
    return await paypal.post_webhook(req, request)

@app.websocket('/chat')
async def websocket_chat(websocket: WebSocket) -> None:
    return await process_websocket_messages(websocket)
