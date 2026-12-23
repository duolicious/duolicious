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
from typing import Annotated
from uuid import UUID
from urllib.parse import parse_qsl

from fastapi import Body, Depends, Path as FastApiPath, Query, WebSocket
from starlette.requests import Request
from starlette.responses import RedirectResponse

import service.api.duotypes as t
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
from service.api.chat.messagestorage.inbox import delete_conversation
from serviceshared.util.coerce import string

def get_ttl_hash(seconds: int = 10) -> int:
    """Return a value that stays constant within each `seconds`-long window, so
    a `@lru_cache`d function keyed on it recomputes at most once per window."""
    return round(time.time() / seconds)

@app.post('/request-otp')
async def post_request_otp(
    request: Request,
    req: t.PostRequestOtp,
) -> object:
    await check_otp_send_limits(request, req.email)
    return await person.post_request_otp(req, client_ip(request))

@app.post('/experiment-exposure')
async def post_experiment_exposure(
    request: Request,
    req: t.PostExperimentExposure,
) -> None:
    await person.post_experiment_exposure(req, client_ip(request))

@app.post('/resend-otp')
async def post_resend_otp(
    request: Request,
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=False,
    )),
) -> object:
    await check_otp_send_limits(request, s.email)
    return await person.post_resend_otp(s, client_ip(request))

@app.post('/check-otp')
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
    return await person.post_check_otp(req, s, client_ip(request))

@app.post('/sign-in-with-google')
async def post_sign_in_with_google(
    request: Request,
    req: t.PostSignInWithGoogle,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='social_sign_in',
    )),
) -> object:
    return await person.post_sign_in_with_google(req, client_ip(request))

@app.post('/sign-in-with-apple')
async def post_sign_in_with_apple(
    request: Request,
    req: t.PostSignInWithApple,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='social_sign_in',
    )),
) -> object:
    return await person.post_sign_in_with_apple(req, client_ip(request))

# Apple Sign-In web/Android OAuth callback. This remains unauthenticated:
# Apple POSTs a form body here, which we convert into a redirect response for
# the client-controlled return URL. See `auth/apple_oauth.py` for the rationale.
#
# This is on its own scope so it doesn't double-bill against
# `social_sign_in`: a single web/Android Apple sign-in hits this
# callback *and* /sign-in-with-apple, and we want the per-day budget
# to be "one sign-in = one slot" not "two slots".
@app.post('/auth/apple/callback')
async def post_auth_apple_callback(
    request: Request,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='apple_oauth_callback',
    )),
) -> object:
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

@app.post('/sign-in-with-discord')
async def post_sign_in_with_discord(
    request: Request,
    req: t.PostSignInWithDiscord,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='social_sign_in',
    )),
) -> object:
    return await person.post_sign_in_with_discord(req, client_ip(request))

@app.get('/auth/discord/authorize')
async def get_auth_discord_authorize(
    q: Annotated[t.GetDiscordAuthorize, Query()],
) -> RedirectResponse:
    return discord_oauth.authorize_redirect(q)

@app.get('/auth/discord/callback')
async def get_auth_discord_callback(
    q: Annotated[t.GetDiscordCallback, Query()],
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='discord_oauth_callback',
    )),
) -> object:
    return discord_oauth.handle_callback(q)

@app.post('/sign-out')
async def post_sign_out(
    s: t.SessionInfo = Depends(session(expected_onboarding_status=None)),
) -> object:
    await person.post_sign_out(s)
    return None

@app.post('/check-session-token')
async def post_check_session_token(
    s: t.SessionInfo = Depends(session(expected_onboarding_status=None)),
) -> object:
    return await person.post_check_session_token(s)

@app.get('/search-locations')
async def get_search_locations(
    request: Request,
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=None,
    )),
) -> object:
    return await location.get_search_locations(request.query_params.get('q'))

@app.get('/reverse-geocode')
async def get_reverse_geocode(
    q: Annotated[t.Coordinates, Query()],
    s: t.SessionInfo = Depends(session(
        expected_onboarding_status=None,
        expected_sign_in_status=None,
    )),
) -> object:
    return await location.get_reverse_geocode(q.lat, q.lon)

@app.patch('/onboardee-info')
async def patch_onboardee_info(
    req: t.PatchOnboardeeInfo,
    s: t.SessionInfo = Depends(session(expected_onboarding_status=False)),
    _account_limited: None = Depends(account_rate_limit(default_limits)),
) -> object:
    return await person.patch_onboardee_info(req, s)

@app.post('/finish-onboarding')
async def post_finish_onboarding(
    req: t.PostFinishOnboarding = t.PostFinishOnboarding(),
    s: t.SessionInfo = Depends(session(expected_onboarding_status=False)),
) -> object:
    return await person.post_finish_onboarding(s, req)

@app.get('/next-questions')
async def get_next_questions(
    request: Request,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await question.get_next_questions(
        s=s,
        n=request.query_params.get('n', '10'),
        o=request.query_params.get('o', '0'),
    )

@app.get('/public-next-questions')
async def get_public_next_questions(request: Request) -> object:
    return await question.get_public_next_questions(
        n=request.query_params.get('n', '10'),
        o=request.query_params.get('o', '0'),
    )

@app.post('/answer')
async def post_answer(
    req: t.PostAnswer,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await qanda.post_answer(req, s)

@app.delete('/answer')
async def delete_answer(
    req: t.DeleteAnswer,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await qanda.delete_answer(req, s)

@app.get('/search')
async def get_search(
    request: Request,
    q: Annotated[t.SearchQuery, Query()],
    s: t.SessionInfo = Depends(session())
) -> object:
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

@app.get('/public-search')
async def get_public_search(q: Annotated[t.PublicSearchQuery, Query()]) -> object:
    return await search.get_public_search(q)

@app.get('/health')
@rate_limit_exempt
async def get_health() -> object:
    return 'status: ok'

@app.get('/prospect-profile/{prospect_handle}')
async def get_prospect_profile(
    prospect_handle: str,
    q: Annotated[t.ProspectProfileQuery, Query()],
    s: t.SessionInfo | None = Depends(session(optional=True)),
) -> object:
    return await person.get_prospect_profile(s, prospect_handle, q)

@app.get('/conversation-prospect/{prospect_handle}')
async def get_conversation_prospect(
    prospect_handle: str,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_conversation_prospect(s, prospect_handle)

@app.post('/skip/by-uuid/{prospect_uuid}')
async def post_skip_by_uuid(
    request: Request,
    prospect_uuid: str,
    req: t.PostSkip = Body(default_factory=t.PostSkip),
    s: t.SessionInfo = Depends(session()),
) -> object:
    person_uuid = string(s.person_uuid, 'person_uuid')

    if req.report_reason:
        await check_ip_and_account(request, report_rate_limit, scope="report")

        await skip_and_report(
            subject_uuid=person_uuid,
            object_uuid=prospect_uuid,
            reason=req.report_reason,
            source='member report',
            violations=claimed_violations(req.report_reason),
        )
    else:
        await skip(person_uuid, prospect_uuid)

    return None

@app.post('/feedback')
async def post_feedback(
    request: Request,
    req: t.PostFeedback,
    s: t.SessionInfo = Depends(session()),
) -> tuple[str, int] | None:
    await check_ip_and_account(request, report_rate_limit, scope="feedback")
    return await feedback.post_feedback(req, s)

@app.post('/satisfaction-survey')
async def post_satisfaction_survey(
    req: t.PostSatisfactionSurvey,
    s: t.SessionInfo = Depends(session()),
) -> bool:
    return await satisfactionsurvey.post_satisfaction_survey(req, s)

@app.post('/satisfaction-survey/answer')
async def post_satisfaction_survey_answer(
    req: t.PostSatisfactionSurveyAnswer,
    s: t.SessionInfo = Depends(session()),
) -> None:
    await satisfactionsurvey.post_satisfaction_survey_answer(req, s)

@app.post('/unskip/by-uuid/{prospect_uuid}')
async def post_unskip_by_uuid(
    prospect_uuid: str,
    s: t.SessionInfo = Depends(session()),
) -> object:
    await person.post_unskip_by_uuid(s, prospect_uuid)
    return None

@app.post('/delete-conversation/by-uuid/{prospect_uuid}')
async def post_delete_conversation_by_uuid(
    request: Request,
    prospect_uuid: UUID,
    req: t.PostDeleteConversation = Body(
        default_factory=t.PostDeleteConversation),
    s: t.SessionInfo = Depends(session()),
) -> None:
    if req.skip:
        await post_skip_by_uuid(request, str(prospect_uuid), req.skip, s)

    await delete_conversation(
        viewer_id=s.person_id,
        viewer_username=string(s.person_uuid, 'person_uuid'),
        prospect_username=str(prospect_uuid))

@app.get('/compare-personalities/{prospect_person_id:int}/{topic}')
async def get_compare_personalities(
    prospect_person_id: int,
    topic: str = FastApiPath(pattern='^(mbti|big5|attachment|politics|other)$'),
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_compare_personalities(s, prospect_person_id, topic)

@app.get('/compare-answers/{prospect_person_id:int}')
async def get_compare_answers(
    request: Request,
    prospect_person_id: int,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_compare_answers(
        s,
        prospect_person_id,
        agreement=request.query_params.get('agreement'),
        topic=request.query_params.get('topic'),
        n=request.query_params.get('n', '10'),
        o=request.query_params.get('o', '0'),
    )

@app.delete('/account')
async def delete_account(
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.delete_or_ban_account(s=s)

@app.post('/deactivate')
async def post_deactivate(
    s: t.SessionInfo = Depends(session()),
) -> object:
    await person.post_deactivate(s=s)
    return None

@app.get('/profile-info')
async def get_profile_info(
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await profileinfo.get_profile_info(s)

@app.delete('/profile-info')
async def delete_profile_info(
    req: t.DeleteProfileInfo,
    s: t.SessionInfo = Depends(session()),
) -> object:
    await profileinfo.delete_profile_info(req, s)
    return None

@app.patch('/profile-info')
async def patch_profile_info(
    req: t.PatchProfileInfo,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await profileinfo.patch_profile_info(req, s)

@app.get('/search-filters')
async def get_search_filters(
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_search_filters(s)

@app.post('/search-filter')
async def post_search_filter(
    req: t.PostSearchFilter,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.post_search_filter(req, s)

@app.get('/search-filter-questions')
async def get_search_filter_questions(
    request: Request,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await question.get_search_filter_questions(
        s=s,
        q=request.query_params.get('q', ''),
        n=request.query_params.get('n', '10'),
        o=request.query_params.get('o', '0'),
    )

@app.post('/search-filter-answer')
async def post_search_filter_answer(
    req: t.PostSearchFilterAnswer,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.post_search_filter_answer(req, s)

@app.get('/search-clubs')
async def get_search_clubs(
    request: Request,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_search_clubs(
        s=s,
        search_str=request.query_params.get('q', ''),
    )

@app.get('/search-public-clubs')
async def get_search_public_clubs(request: Request) -> object:
    return await person.get_search_clubs(
        s=None,
        search_str=request.query_params.get('q', ''),
    )

@app.get('/club/{name:path}')
async def get_club(name: str) -> object:
    result = await person.get_club(
        name=name,
        ttl_hash=get_ttl_hash(seconds=300))
    if result is None:
        return '', 404
    return result

@app.get('/club-card')
async def get_club_card(
    q: Annotated[t.ClubCardQuery, Query()],
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_club_card(s, q)

@app.post('/join-club')
async def post_join_club(
    req: t.PostJoinClub,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.post_join_club(req, s)

@app.post('/leave-club')
async def post_leave_club(
    req: t.PostLeaveClub,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.post_leave_club(req, s)

@app.post('/spotify/authorize')
async def post_spotify_authorize(
    req: t.PostSpotifyAuthorize,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.post_spotify_authorize(req, s)

@app.get('/spotify/callback')
async def get_spotify_callback(
    request: Request,
    _limited: None = Depends(ip_rate_limit(
        auth_rate_limit,
        scope='spotify_oauth_callback',
    )),
) -> object:
    return await spotify_oauth.handle_callback(
        code=request.query_params.get('code') or '',
        state=request.query_params.get('state') or '',
        error=request.query_params.get('error'),
    )

@app.post('/disconnect-spotify')
async def post_disconnect_spotify(
    s: t.SessionInfo = Depends(session()),
) -> object:
    await person.post_disconnect_spotify(s)
    return None

@app.get('/update-notifications')
async def get_update_notifications(request: Request) -> object:
    return await person.get_update_notifications(
        token=request.query_params.get('token', ''),
        type=request.query_params.get('type', ''),
        frequency=request.query_params.get('frequency', ''),
    )

@app.post('/unsubscribe')
async def post_unsubscribe(token: str) -> object:
    return await person.post_unsubscribe(token)

@app.get('/feed-v2')
async def get_feed_v2(
    request: Request,
    s: t.SessionInfo = Depends(session()),
) -> object:
    valid_datetime = t.ValidDatetime.model_validate(
        {'datetime': request.query_params.get('before')}
    )

    return await search.get_feed_v2(s=s, before=valid_datetime.datetime)

@app.post('/verification-selfie')
async def post_verification_selfie(
    req: t.PostVerificationSelfie,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.post_verification_selfie(req, s)

@app.post('/verify')
async def post_verify(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="verify",
    )),
) -> object:
    await person.post_verify(s)
    return None

@app.get('/check-verification')
async def get_check_verification(
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await person.get_check_verification(s)

@app.post('/liveness-session')
async def post_liveness_session(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="liveness",
    )),
) -> object:
    return await facecheck.post_liveness_session(s)

@app.post('/liveness-session/{session_id}/verify')
async def post_liveness_verify(
    session_id: str = FastApiPath(pattern='^[0-9a-f-]{36}$'),
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await facecheck.post_liveness_verify(s, session_id)

@app.post('/age-check')
async def post_age_check(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="age-check",
    )),
) -> object:
    return await agecheck.post_age_check(s)

@app.post('/age-check/claim')
async def post_age_check_claim(
    req: t.PostAgeCheckClaim,
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="age-check-claim",
    )),
) -> object:
    return await agecheck.post_age_check_claim(s, req)

@app.post('/age-check/finish')
async def post_age_check_finish(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        verify_rate_limit,
        scope="age-check-finish",
    )),
) -> object:
    return await agecheck.post_age_check_finish(s)

@app.get('/stats')
async def get_stats(request: Request) -> object:
    return await person.get_stats(
        club_name=request.query_params.get('club-name'))

@app.get('/admin/ban-link/{token}')
async def get_admin_ban_link(
    token: str,
) -> object:
    return await person.get_admin_ban_link(token)

@app.get('/admin/ban/{token}')
async def get_admin_ban(
    token: str,
) -> object:
    return await person.get_admin_ban(token)

@app.get('/admin/shadow-ban-link/{token}')
async def get_admin_shadow_ban_link(
    token: UUID,
) -> object:
    return await person.get_admin_confirmation_link(token, 'shadow-ban')

@app.get('/admin/shadow-ban/{token}')
async def get_admin_shadow_ban(
    token: UUID,
) -> object:
    return await person.get_admin_shadow_ban(token)

@app.get('/admin/mark-safe-link/{token}')
async def get_admin_mark_safe_link(
    token: UUID,
) -> object:
    return await person.get_admin_confirmation_link(token, 'mark-safe')

@app.get('/admin/mark-safe/{token}')
async def get_admin_mark_safe(
    token: UUID,
) -> object:
    return await person.get_admin_mark_safe(token)

@app.get('/admin/delete-photo-link/{token}')
async def get_admin_delete_photo_link(
    token: str,
) -> object:
    return await person.get_admin_delete_photo_link(token)

@app.get('/admin/delete-photo/{token}')
async def get_admin_delete_photo(
    token: str,
) -> object:
    return await person.get_admin_delete_photo(token)

@app.get('/export-data-token')
async def get_export_data_token(
    s: t.SessionInfo = Depends(session()),
    _limited: None = Depends(ip_and_account_rate_limit(
        export_data_rate_limit,
        scope="export_data_token",
    )),
) -> object:
    return await person.get_export_data_token(s=s)

@app.get('/export-data/{token}')
async def get_export_data(token: str) -> object:
    return await person.get_export_data(token=token)

@app.post('/revenuecat')
async def post_revenuecat(request: Request, req: t.PostRevenuecat) -> object:
    return await revenuecat.post_revenuecat(req, request)

@app.get('/paypal/plans')
async def get_paypal_plans() -> object:
    return await paypal.get_plans()

@app.post('/paypal/subscribe')
async def post_paypal_subscribe(
    req: t.PostPaypalSubscribe,
    s: t.SessionInfo = Depends(session()),
) -> object:
    return await paypal.post_subscribe(req, s)

@app.get('/paypal/return/{target}')
async def get_paypal_return(
    target: str = FastApiPath(pattern='^(web|apex)$'),
    subscription_id: str = '',
) -> object:
    return await paypal.get_return(target, subscription_id)

@app.post('/paypal/cancel')
async def post_paypal_cancel(s: t.SessionInfo = Depends(session())) -> object:
    return await paypal.post_cancel(s)

@app.post('/paypal/webhook')
async def post_paypal_webhook(request: Request, req: t.PostPaypalWebhook) -> object:
    return await paypal.post_webhook(req, request)

@app.websocket('/chat')
async def websocket_chat(websocket: WebSocket) -> None:
    return await process_websocket_messages(websocket)
