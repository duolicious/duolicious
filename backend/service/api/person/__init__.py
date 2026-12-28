from contextlib import suppress
from serviceshared.database import (
    Row,
    Tx,
    api_tx,
    lock_people,
    person_tx,
    row_bool,
    row_float,
    row_int,
    row_vector,
)
from serviceshared.database._row import row_int_or_none
from service.api.gold.paypal import live_subscription_ids
from serviceshared import paypal
from collections.abc import Mapping, Sequence
from serviceshared.matching.traits import trait_percentiles
from serviceshared.util import parse_uuid
from serviceshared.util.coerce import string
from service.api.person.bestage import best_age
from service.api.person.clubsuggestions import (
    refreshed_suggested_clubs,
    suggested_clubs,
)
from service.api.person.bestdistance import (
    CANDIDATE_LIMIT,
    NO_CANDIDATES,
    best_country_and_distance,
    distance_preference,
)
from service.api.person.urlslug import reserve_onboardee_url_slug
import service.api.duotypes as t
import service.api.responsetypes as r
from service.api.location import SQL_POINT, snap_to_grid
import json
import secrets
from service.api import sessioncache
from service.api.auth.discord_oauth import verify_discord_code
from service.api.auth.spotify_oauth import build_authorize_url
from serviceshared.spotify.sql import (
    Q_DISCONNECT_SPOTIFY,
    Q_INSERT_SPOTIFY_OAUTH_STATE,
)
from service.api.duohash import sha512
from service.api.person.sql import *
from serviceshared.antiabuse.networkactivity.count import (
    count_network_activity,
)
from serviceshared.antiabuse.lodgereport import shadow_ban
from serviceshared.deleteconversation import delete_conversation
from service.api.search.sql import Q_SET_SEARCH_PREFERENCE_CLUB
from service.api.search.sql.search import (
    CLUB_CARD_MEMBERS,
    Q_CLUB_MEMBERS,
    Q_CLUB_MEMBERS_FIRST_RANK,
    Q_SEARCHER,
    build_prospect_count,
)
from service.api.search import similar_profiles
from service.api.searchfilters import Q_SEARCH_PARAMETERS, TWO_WAY_FILTER_KEYS
from serviceshared.commonsql import *
from service.api.qanda import _flush_session_answers
from serviceshared.constants import VISITOR_ONLINE_TIMEOUT_SECONDS
from service.api.person.visitornotification import notify_of_visit
from service.api.person.visitorspush import publish_visit
from service.api.notificationdue import enqueue_notification_due
from service.api.person.images import load_image, put_image_in_object_store
from service.api.person.rudecheck import reject_rude_or_banned
from service.api.person.template import otp_template
import logging
import re
from serviceshared.smtp import aws_smtp
from serviceshared.unsubscribe import person_uuid_from_token
from starlette.responses import Response
from starlette.concurrency import run_in_threadpool
from dataclasses import dataclass
from typing import Literal
from uuid import UUID
import psycopg
from serviceshared.antiabuse.antispam.signupemail import (
    get_email_info,
    normalize_email,
)
from serviceshared.antiabuse import anonymizers
from service.api.async_lru_cache import AsyncLruCache
from service.api.search.rediscache import redis_cache
from datetime import datetime, timezone
from urllib.parse import quote
from service.api.person.duophoto import CropSize
from service.api.auth.session import sign_out, enforce_session_limit
from service.api.auth.social import (
    SocialAuthError,
    verify_apple_identity_token,
    verify_google_id_token,
)
from serviceshared.verification.messages import (
    V_QUEUED,
    V_REUSED_SELFIE,
    V_UPLOADING_PHOTO,
)


from serviceshared.duoenv.api import ENV as DUO_ENV
from serviceshared.duoenv.shared import R2_ACCT_ID

logger = logging.getLogger(__name__)



async def _send_otp(email: str, otp: str) -> None:
    if email.endswith('@example.com'):
        return

    # smtp.send is blocking; keep it off the event loop.
    with suppress(Exception):
        await run_in_threadpool(
            aws_smtp.send,
            subject=f"{otp} is your Duolicious sign-in code",
            body=otp_template(otp),
            to_addr=email,
            from_addr='noreply-otp@duolicious.app',
        )

@dataclass(frozen=True)
class _SignupGate:
    # An (error, status) response to return early with, or None to proceed.
    error: tuple[str, int] | None

    # ASNs to record on the new session; None when unknown or not a sign-up.
    asns: list[int] | None


async def _gate_signup(
    normalized_email: str,
    remote_addr: str | None,
    is_signup: bool,
) -> _SignupGate:
    """Gate for sign-ups: bans (`Q_IS_BANNED`), then a best-effort, fail-open
    anonymizer check (FireHOL lists plus the ASN blocklist). Sign-ins are
    never blocked."""
    if not is_signup:
        return _SignupGate(error=None, asns=None)

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_IS_BANNED, dict(
            normalized_email=normalized_email,
            ip_address=remote_addr,
        ))
        banned = await tx.fetchone()

    if banned:
        return _SignupGate(error=('Banned', 461), asns=None)

    if not remote_addr:
        return _SignupGate(error=('IP address blocked', 460), asns=None)

    result = await anonymizers.check(remote_addr)

    if result.blocked:
        return _SignupGate(error=('IP address blocked', 460), asns=result.asns)

    return _SignupGate(error=None, asns=result.asns)


def _new_session_token() -> tuple[str, str]:
    session_token = secrets.token_hex(64)
    return session_token, sha512(session_token)

def _otp_from_rows(rows: Sequence[Mapping[str, object]]) -> str | None:
    try:
        row, *_ = rows
        otp = row['otp']
        if not isinstance(otp, str):
            return None
        return otp
    except:
        return None

async def _update_best_search_preferences(tx: Tx, person_id: int) -> None:
    age = row_int(
        await tx.require_one(Q_PERSON_AGE, params=dict(person_id=person_id)),
        'age',
    )
    bounds = best_age(age)
    prefs = await tx.require_one(
        Q_SEARCH_PARAMETERS,
        params=dict(searcher_person_id=person_id),
    )

    async def count_within(distance_km: float, same_country_only: bool) -> int:
        query, params = build_prospect_count(
            searcher_person_id=person_id,
            prefs=prefs | dict(
                distance_meters=round(distance_km * 1000),
                same_country_only=same_country_only,
                min_age=bounds.min_age,
                max_age=bounds.max_age,
            ),
            limit=CANDIDATE_LIMIT,
        )
        return row_int(await tx.require_one(query, params=params), 'candidates')

    try:
        async with tx.connection.transaction():
            same_country_only, candidates = await best_country_and_distance(
                count_within
            )
    except psycopg.errors.QueryCanceled:
        same_country_only, candidates = False, NO_CANDIDATES

    is_joining_club = row_bool(
        await tx.require_one(Q_IS_JOINING_CLUB, params=dict(person_id=person_id)),
        'is_joining_club',
    )

    await tx.execute(Q_UPDATE_BEST_SEARCH_PREFERENCES, params=dict(
        person_id=person_id,
        min_age=bounds.min_age,
        max_age=bounds.max_age,
        distance=distance_preference(candidates, is_joining_club=is_joining_club),
        same_country_only=same_country_only and not is_joining_club,
    ))


async def _handle_pending_club(
    tx: Tx,
    person_id: int | None,
    pending_club_name: str | None,
) -> Row:
    club_params = dict(
        person_id=person_id,
        club_name=pending_club_name,
        pending_club_name=pending_club_name,
        do_modify=True,
        update_event=False,
    )
    if person_id is not None and pending_club_name is not None:
        await tx.execute(Q_JOIN_CLUB, club_params)
        await tx.execute(Q_SET_SEARCH_PREFERENCE_CLUB, club_params)
    return await tx.require_one(Q_GET_SESSION_CLUBS, club_params)



async def post_request_otp(
    req: t.PostRequestOtp,
    remote_addr: str | None,
) -> r.SessionToken | tuple[str, int]:
    normalized = normalize_email(req.email)

    email_info = await get_email_info(req.email, normalized)

    if not email_info.domain_ok:
        return 'Disposable email', 400

    gate = await _gate_signup(
        normalized, remote_addr, is_signup=not email_info.registered)
    if gate.error:
        return gate.error

    session_token, session_token_hash = _new_session_token()

    # Stash any answers the user gave before signing up on the session row, to
    # be flushed onto their profile once the session resolves to a person.
    answers = json.dumps([
        dict(question_id=a.question_id, answer=a.answer, public=a.public)
        for a in req.answers
    ]) if req.answers else None

    params = dict(
        email=req.email,
        normalized_email=normalized,
        pending_club_name=req.pending_club_name,
        ref=req.ref,
        is_dev=DUO_ENV == 'dev',
        session_token_hash=session_token_hash,
        ip_address=remote_addr,
        answers=answers,
        asns=gate.asns,
    )

    async with api_tx() as tx:
        await tx.execute(Q_INSERT_DUO_SESSION, params)
        rows = await tx.fetchall()

    otp = _otp_from_rows(rows)
    if otp is None:
        # The ban path is handled above; reaching here means the OTP
        # CTE returned no rows for some other reason (e.g. the
        # `bad_email_domain` filter on a new sign-up). Surfacing
        # 'Banned' is a deliberate vagueness — we don't tell the
        # caller which guardrail tripped.
        return 'Banned', 461

    await _send_otp(req.email, otp)

    return r.SessionToken(session_token=session_token)

async def post_resend_otp(
    s: t.SessionInfo,
    remote_addr: str | None,
) -> tuple[str, int] | None:
    # A session without a person is an in-progress sign-up, so the gate from
    # `post_request_otp` still applies.
    normalized = normalize_email(s.email)

    gate = await _gate_signup(
        normalized, remote_addr, is_signup=s.person_id is None)
    if gate.error:
        return gate.error

    params = dict(
        email=s.email,
        normalized_email=normalized,
        is_dev=DUO_ENV == 'dev',
        session_token_hash=s.session_token_hash,
        ip_address=remote_addr,
    )

    async with api_tx() as tx:
        await tx.execute(Q_UPDATE_OTP, params)
        rows = await tx.fetchall()

    otp = _otp_from_rows(rows)
    if otp is None:
        return 'Banned', 461

    await _send_otp(s.email, otp)
    return None

async def post_check_otp(
    req: t.PostCheckOtp,
    s: t.SessionInfo,
    remote_addr: str | None,
) -> r.SignedIn | tuple[str, int]:
    gate = await _gate_signup(
        normalize_email(s.email), remote_addr, is_signup=s.person_id is None)
    if gate.error:
        return gate.error

    params = dict(
        otp=req.otp,
        session_token_hash=s.session_token_hash,
        pending_club_name=s.pending_club_name,
    )

    async with person_tx(s.person_id) as tx:
        await tx.execute(Q_MAYBE_DELETE_ONBOARDEE, params)
        await tx.execute(Q_MAYBE_SIGN_IN, params)
        row = await tx.fetchone()

        if not row:
            return 'Invalid OTP', 401

        clubs = await _handle_pending_club(
            tx, s.person_id, s.pending_club_name)

        await tx.execute(Q_UPDATE_LAST, dict(person_uuid=row['person_uuid']))

        if row['person_id'] is not None:
            await _flush_session_answers(
                tx, s.session_token_hash, row['person_id'])
            await tx.execute(Q_PROMOTE_PENDING_SOCIAL_IDENTITY, dict(
                session_token_hash=s.session_token_hash,
                person_id=row['person_id'],
            ))

    await sessioncache.delete_session(s.session_token_hash)

    await enforce_session_limit(row['person_id'], s.session_token_hash)

    return r.SignedIn(
        onboarded=row['person_id'] is not None,
        **row,
        **clubs,
    )

async def post_experiment_exposure(
    req: t.PostExperimentExposure,
    remote_addr: str | None,
) -> None:
    async with api_tx() as tx:
        await tx.execute(Q_INSERT_EXPERIMENT_EXPOSURE, dict(
            **req.model_dump(),
            ip_address=remote_addr,
        ))

async def post_sign_out(s: t.SessionInfo) -> None:
    await sign_out([s.session_token_hash])

async def _sign_in_with_social(
    provider: str,
    claims: t.SocialClaims,
    req: t.SignInRequest,
    remote_addr: str | None,
) -> r.SocialSignedIn | r.SessionTokenPendingOtp | tuple[str, int]:
    session_token, session_token_hash = _new_session_token()
    email = claims.email
    normalized = normalize_email(email)
    trusted = provider in ('google', 'apple')

    async with api_tx() as tx:
        row_tx = await tx.execute(Q_LOOKUP_SOCIAL_IDENTITY, dict(
            provider=provider,
            provider_sub=claims.sub,
        ))
        row: Row | None = await row_tx.fetchone()
        person_id: int | None = row['person_id'] if row else None

        email_match: Row | None = None
        if person_id is None and email:
            email_match_tx = await tx.execute(Q_LOOKUP_PERSON_BY_EMAIL, dict(
                normalized_email=normalized,
                email=email,
            ))
            email_match = await email_match_tx.fetchone()

        if email_match:
            person_id = email_match['person_id']

    needs_otp = email_match is not None and not (
        trusted and claims.email_verified)

    if person_id is None and not email:
        return (
            'Your account with the sign-in provider has no email address. '
            'Add one and try again.',
            409,
        )

    if person_id is None and not claims.email_verified:
        return (
            'Your email address is not verified with the sign-in provider. '
            'Verify it and try again.',
            409,
        )

    if person_id is None and not trusted and not (
            await get_email_info(email, normalized)).domain_ok:
        return 'We don’t support that email provider', 409

    # The gate does external HTTP; never hold a transaction open across it. The
    # first transaction above is read-only, so all writes stay atomic in the
    # second one below.
    gate = await _gate_signup(
        normalized, remote_addr, is_signup=person_id is None)
    if gate.error:
        return gate.error

    async with person_tx(person_id) as tx:
        if email_match and not needs_otp:
            await tx.execute(Q_INSERT_SOCIAL_IDENTITY, dict(
                provider=provider,
                provider_sub=claims.sub,
                person_id=person_id,
                email=email,
            ))

        if person_id is None:
            await tx.execute(Q_UPSERT_ONBOARDEE_FOR_SOCIAL, dict(email=email))

        pending = person_id is None or needs_otp
        await tx.execute(Q_INSERT_DUO_SESSION_SOCIAL, dict(
            session_token_hash=session_token_hash,
            person_id=person_id,
            email=email,
            pending_club_name=req.pending_club_name,
            ref=req.ref,
            ip_address=remote_addr,
            signed_in=not needs_otp,
            pending_social_provider=provider if pending else None,
            pending_social_sub=claims.sub if pending else None,
            asns=gate.asns,
        ))

        if needs_otp:
            return r.SessionTokenPendingOtp(
                session_token=session_token, otp_email=email)

        if person_id is not None:
            profile = await tx.require_one(Q_AFTER_SOCIAL_SIGN_IN, dict(
                person_id=person_id,
            ))
        else:
            profile = dict(
                person_id=None,
                person_uuid=None,
                has_gold=False,
                units=None,
                name=None,
            )

        clubs = await _handle_pending_club(
            tx, person_id, req.pending_club_name)

        if profile.get('person_uuid'):
            await tx.execute(Q_UPDATE_LAST, dict(person_uuid=profile['person_uuid']))

    await enforce_session_limit(person_id, session_token_hash)

    return r.SocialSignedIn(
        session_token=session_token,
        onboarded=person_id is not None,
        **profile,
        **clubs,
    )

async def post_sign_in_with_google(
    req: t.PostSignInWithGoogle,
    remote_addr: str | None,
) -> r.SocialSignedIn | r.SessionTokenPendingOtp | tuple[str, int]:
    try:
        claims = verify_google_id_token(req.id_token)
    except SocialAuthError as e:
        return f'Invalid Google token: {e}', 401

    return await _sign_in_with_social('google', claims, req, remote_addr)

async def post_sign_in_with_apple(
    req: t.PostSignInWithApple,
    remote_addr: str | None,
) -> r.SocialSignedIn | r.SessionTokenPendingOtp | tuple[str, int]:
    try:
        claims = verify_apple_identity_token(
            req.identity_token, expected_nonce=req.nonce)
    except SocialAuthError as e:
        return f'Invalid Apple token: {e}', 401

    return await _sign_in_with_social('apple', claims, req, remote_addr)

async def post_sign_in_with_discord(
    req: t.PostSignInWithDiscord,
    remote_addr: str | None,
) -> r.SocialSignedIn | r.SessionTokenPendingOtp | tuple[str, int]:
    claims = await verify_discord_code(req.code, req.code_verifier)
    if claims is None:
        return 'Invalid Discord code', 401

    return await _sign_in_with_social('discord', claims, req, remote_addr)

async def post_check_session_token(
    s: t.SessionInfo,
) -> r.Session | tuple[str, int]:
    params = dict(
        person_id=s.person_id,
        pending_club_name=s.pending_club_name,
    )

    async with api_tx() as tx:
        row_tx = await tx.execute(Q_CHECK_SESSION_TOKEN, params)
        row = await row_tx.fetchone()

        if not row:
            return 'Invalid token', 401

        club_params = dict(
            person_id=s.person_id,
            pending_club_name=s.pending_club_name,
        )

        clubs = await tx.require_one(Q_GET_SESSION_CLUBS, club_params)

        return r.Session(onboarded=s.onboarded, **row, **clubs)


async def patch_onboardee_info(
    req: t.PatchOnboardeeInfo,
    s: t.SessionInfo,
) -> r.UrlSlug | tuple[str, int] | None:
    [field_name] = req.__pydantic_fields_set__
    field_value = req.dict()[field_name]

    await reject_rude_or_banned(field_name, req)

    if field_name == 'name':
        name = string(field_value)
        name_params = dict(
            email=s.email,
            field_value=name,
        )

        q_set_onboardee_field = """
            INSERT INTO onboardee (
                email,
                name
            ) VALUES (
                %(email)s,
                %(field_value)s
            ) ON CONFLICT (email) DO UPDATE SET
                name = EXCLUDED.name
            """

        async with api_tx() as tx:
            await tx.execute(q_set_onboardee_field, name_params)
            return await reserve_onboardee_url_slug(tx, s.email, name)
    elif field_name == 'date_of_birth':
        params = dict(
            email=s.email,
            field_value=field_value
        )

        q_set_onboardee_field = """
            INSERT INTO onboardee (
                email,
                date_of_birth
            ) VALUES (
                %(email)s,
                %(field_value)s
            ) ON CONFLICT (email) DO UPDATE SET
                date_of_birth = EXCLUDED.date_of_birth
            """

        async with api_tx() as tx:
            await tx.execute(q_set_onboardee_field, params)
    elif field_name == 'location':
        params = dict(
            email=s.email,
            long_friendly=field_value
        )

        q_set_onboardee_field = """
            INSERT INTO onboardee (
                email,
                coordinates
            ) SELECT
                %(email)s,
                coordinates
            FROM location
            WHERE long_friendly = %(long_friendly)s
            ON CONFLICT (email) DO UPDATE SET
                coordinates = EXCLUDED.coordinates
            """
        async with api_tx() as tx:
            await tx.execute(q_set_onboardee_field, params)
            if tx.rowcount != 1:
                return 'Unknown location', 400
    elif field_name == 'coordinates':
        params = dict(email=s.email, **snap_to_grid(**field_value))

        q_set_onboardee_field = f"""
            INSERT INTO onboardee (email, coordinates)
            VALUES (%(email)s, {SQL_POINT})
            ON CONFLICT (email) DO UPDATE SET coordinates = EXCLUDED.coordinates
            """
        async with api_tx() as tx:
            await tx.execute(q_set_onboardee_field, params)
    elif field_name == 'gender':
        params = dict(
            email=s.email,
            gender=field_value
        )

        q_set_onboardee_field = """
            INSERT INTO onboardee (
                email,
                gender_id
            ) SELECT
                %(email)s,
                id
            FROM gender
            WHERE name = %(gender)s
            ON CONFLICT (email) DO UPDATE SET
                gender_id = EXCLUDED.gender_id
            """

        async with api_tx() as tx:
            await tx.execute(q_set_onboardee_field, params)
    elif field_name == 'other_peoples_genders':
        params = dict(
            email=s.email,
            genders=field_value
        )

        q_set_onboardee_field = """
            INSERT INTO onboardee_search_preference_gender (
                email,
                gender_id
            )
            SELECT
                %(email)s,
                id
            FROM gender
            WHERE name = ANY(%(genders)s)
            ON CONFLICT (email, gender_id) DO UPDATE SET
                gender_id = EXCLUDED.gender_id
            """

        async with api_tx() as tx:
            await tx.execute(q_set_onboardee_field, params)
    else:
        return f'Invalid field name {field_name}', 400

    return None

async def post_finish_onboarding(
    s: t.SessionInfo,
    req: t.PostFinishOnboarding,
) -> r.FinishedOnboarding:
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute('SET LOCAL statement_timeout = 15000') # 15 seconds

        finish_onboarding_params = dict(
            email=s.email,
            normalized_email=normalize_email(s.email),
        )

        row = await tx.require_one(
            Q_FINISH_ONBOARDING,
            params=finish_onboarding_params)

        person_id = row['person_id']

        # `person_id` comes from the INSERT's own sequence rather than one of
        # its params, so this write's subject has to be named here, in the
        # one-statement window right after it runs and before anything else
        # touches the transaction -- including the call below.
        tx.attribute([person_id])

        await _update_best_search_preferences(tx, person_id)

        # If this user signed up via Google/Apple, drain the pending
        # provider identity from `duo_session` into `social_identity` now
        # that the new `person` row exists.
        await tx.execute(Q_PROMOTE_PENDING_SOCIAL_IDENTITY, dict(
            session_token_hash=s.session_token_hash,
            person_id=person_id,
        ))

        await tx.execute(Q_INSERT_PERSON_REF, dict(
            session_token_hash=s.session_token_hash,
            person_id=person_id,
        ))

        if req.web_visitor_id:
            await tx.execute(Q_INSERT_WEB_VISITOR_SIGN_UP, dict(
                web_visitor_id=req.web_visitor_id,
            ))

        clubs = await _handle_pending_club(
            tx,
            person_id,
            s.pending_club_name,
        )

        await _flush_session_answers(
            tx,
            s.session_token_hash,
            person_id,
        )

    await count_network_activity('sign_ups', [person_id])

    await sessioncache.delete_session(s.session_token_hash)

    return r.FinishedOnboarding(**row, **clubs)

async def get_prospect_profile(
    s: t.SessionInfo | None,
    prospect_handle: str,
    q: t.ProspectProfileQuery,
) -> r.ProspectProfile | tuple[str, int]:
    params = dict(
        person_id=s.person_id if s is not None else None,
        prospect_handle=prospect_handle,
        prospect_uuid=parse_uuid(prospect_handle),
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_SELECT_PROSPECT_PROFILE, params)
        row = await row_tx.fetchone()

    if not row:
        return '', 404

    profile = r.ProspectProfile(theme=t.Theme(**row), **row)

    if row['is_visible_visit']:
        enqueue_notification_due(profile.person_id, 'visitor')

    if q.similar_profiles is not False:
        profile.similar_profiles = await similar_profiles(
            viewer_person_id=s.person_id if s is not None else None,
            prospect_person_id=profile.person_id,
            answers=(
                q.similar_profiles.root
                if isinstance(q.similar_profiles, t.PublicAnswers)
                else None
            ),
        )

    if s is None:
        return profile

    if s.person_id is not None and s.person_uuid is not None:
        prospect_online = (
            profile.seconds_since_last_online is not None and
            profile.seconds_since_last_online < VISITOR_ONLINE_TIMEOUT_SECONDS
        )

        await publish_visit(
            viewer_id=s.person_id,
            viewer_uuid=s.person_uuid,
            prospect_id=profile.person_id,
            prospect_uuid=str(profile.person_uuid),
            prospect_online=prospect_online,
        )

        await notify_of_visit(
            viewer_id=s.person_id,
            prospect_id=profile.person_id,
            prospect_uuid=str(profile.person_uuid),
            prospect_online=prospect_online,
        )

    return profile

async def get_conversation_prospect(
    s: t.SessionInfo,
    prospect_handle: str,
) -> r.ConversationProspect | tuple[str, int]:
    params = dict(
        person_id=s.person_id,
        prospect_handle=prospect_handle,
        prospect_uuid=parse_uuid(prospect_handle),
    )

    async with api_tx('READ COMMITTED') as tx:
        api_row = await (
            await tx.execute(Q_SELECT_CONVERSATION_PROSPECT, params)
        ).fetchone()
        if not api_row:
            return '', 404

        profile = api_row.get('j')
        if not profile:
            return '', 404

        return r.ConversationProspect(**profile)

async def post_unskip_by_uuid(s: t.SessionInfo, prospect_uuid: UUID) -> None:
    params = dict(
        subject_person_id=s.person_id,
        prospect_uuid=prospect_uuid,
    )

    async with api_tx() as tx:
        await tx.execute(Q_DELETE_SKIPPED_BY_UUID, params)

async def post_delete_conversation_by_uuid(
    s: t.SessionInfo,
    prospect_uuid: UUID,
) -> None:
    async with api_tx('READ COMMITTED') as tx:
        await delete_conversation(
            tx, UUID(string(s.person_uuid, 'person_uuid')), prospect_uuid)

async def get_compare_personalities(
    s: t.SessionInfo,
    prospect_person_id: int,
    topic: str
) -> list[r.ComparedTrait] | tuple[str, int]:
    url_topic_to_db_topic = {
        'mbti': 'MBTI',
        'big5': 'Big 5',
        'attachment': 'Attachment Style',
        'politics': 'Politics',
        'other': 'Other',
    }

    if topic not in url_topic_to_db_topic:
        return 'Topic not found', 404

    db_topic = url_topic_to_db_topic[topic]

    params = dict(
        person_id=s.person_id,
        prospect_person_id=prospect_person_id,
        topic=db_topic,
    )

    async with api_tx('READ COMMITTED') as tx:
        traits_tx = await tx.execute(Q_SELECT_TRAITS, params)
        traits = await traits_tx.fetchall()
        people_tx = await tx.execute(Q_SELECT_ANSWER_VECTORS, params)
        people = {row['id']: row for row in await people_tx.fetchall()}

    if not traits:
        return []

    prospect = people[prospect_person_id]
    person_percentiles, prospect_percentiles = (
        trait_percentiles(row_vector(row, 'answer_vector'), row['count_answers'])
        for row in (people[s.person_id], prospect))

    traits.sort(key=lambda trait: (
        -prospect_percentiles.get(trait['id'], 0), trait['trait_name']))

    return [
        r.ComparedTrait(
            trait_name=trait['trait_name'],
            trait_min_label=trait['trait_min_label'],
            trait_max_label=trait['trait_max_label'],
            trait_description=trait['trait_description'],
            person_percentage=person_percentiles.get(trait['id']),
            prospect_name=prospect['name'],
            prospect_percentage=prospect_percentiles.get(trait['id']),
        )
        for trait in traits]

async def get_compare_answers(
    s: t.SessionInfo,
    prospect_person_id: int,
    agreement: str,
    topic: str,
    n: int,
    o: int,
) -> list[r.ComparedAnswer]:
    params = dict(
        person_id=s.person_id,
        prospect_person_id=prospect_person_id,
        agreement=agreement.capitalize(),
        topic=topic.capitalize(),
        n=n,
        o=o,
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_ANSWER_COMPARISON, params)
        return [r.ComparedAnswer(**row) for row in await row_tx.fetchall()]

class _SubscriptionNotCancelled(Exception):
    pass

async def delete_or_ban_account(
    s: t.SessionInfo | None,
    admin_ban_token: str | None = None,
) -> list[r.DeletedAccount] | tuple[str, int]:
    try:
        cancelled = await _cancel_subscriptions(s, admin_ban_token)
        rows = await _delete_or_ban_account(s, admin_ban_token, cancelled)
        return [r.DeletedAccount(**row) for row in rows]
    except _SubscriptionNotCancelled:
        return 'PayPal request failed', 502

async def _cancel_subscriptions(
    s: t.SessionInfo | None,
    admin_ban_token: str | None,
) -> set[str]:
    async with api_tx('READ COMMITTED') as tx:
        if admin_ban_token:
            row_tx = await tx.execute(
                Q_PERSON_ID_BY_ADMIN_BAN_TOKEN,
                params=dict(token=admin_ban_token)
            )
            person_ids = [r['person_id'] for r in await row_tx.fetchall()]
        elif s:
            person_ids = [s.person_id]
        else:
            raise ValueError('At least one parameter must not be None')

        subscription_ids = await live_subscription_ids(tx, person_ids)

    for subscription_id in subscription_ids:
        if not await paypal.cancel_subscription(subscription_id):
            raise _SubscriptionNotCancelled()

    return set(subscription_ids)

async def _delete_or_ban_account(
    s: t.SessionInfo | None,
    admin_ban_token: str | None,
    cancelled: set[str],
) -> list[Row]:
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute('SET LOCAL statement_timeout = 30_000')  # 30 seconds

        if admin_ban_token:
            row_tx = await tx.execute(
                Q_ADMIN_BAN,
                params=dict(token=admin_ban_token)
            )
            rows = await row_tx.fetchall()
        elif s:
            rows = [
                dict(
                    person_id=s.person_id,
                    person_uuid=s.person_uuid
                )
            ]
        else:
            raise ValueError('At least one parameter must not be None')

        person_ids = [r['person_id'] for r in rows if r['person_id'] is not None]
        if person_ids:
            await lock_people(tx, ids=person_ids, strength='FOR UPDATE')
            row_tx = await tx.execute(
                Q_SELECT_SESSION_TOKEN_HASHES_BY_PERSON_ID,
                params=dict(person_ids=person_ids),
            )
            session_token_rows = await row_tx.fetchall()
            session_token_hashes = [
                r['session_token_hash']
                for r in session_token_rows
            ]
        else:
            session_token_hashes = []

        if set(await live_subscription_ids(tx, person_ids)) - cancelled:
            raise _SubscriptionNotCancelled()

        await tx.executemany(Q_DELETE_ACCOUNT, params_seq=rows)

    await sign_out(session_token_hashes)

    return rows

async def post_deactivate(s: t.SessionInfo) -> None:
    params = dict(person_id=s.person_id)

    async with person_tx(s.person_id) as tx:
        row_tx = await tx.execute(Q_POST_DEACTIVATE, params)
        rows = await row_tx.fetchall()

    for row in rows:
        await sessioncache.delete_session(row['session_token_hash'])


async def get_search_filters(s: t.SessionInfo) -> r.SearchFilters:
    return r.SearchFilters(
        **await get_search_filters_by_person_id(person_id=s.person_id))

async def get_search_filters_by_person_id(
    person_id: int | None,
) -> Row:
    params = dict(person_id=person_id)

    async with api_tx('READ COMMITTED') as tx:
        return (await tx.require_one(Q_GET_SEARCH_FILTERS, params))['j']

_ENUM_SEARCH_FILTER_FIELDS = {
    'gender':                ('gender_ids',              'gender'),
    'orientation':           ('orientation_ids',         'orientation'),
    'ethnicity':             ('ethnicity_ids',           'ethnicity'),
    'body_type':             ('body_type_ids',           'body_type'),
    'has_a_profile_picture': ('has_profile_picture_ids', 'yes_no'),
    'looking_for':           ('looking_for_ids',         'looking_for'),
    'smoking':               ('smoking_ids',             'yes_no_optional'),
    'drinking':              ('drinking_ids',            'frequency'),
    'drugs':                 ('drugs_ids',               'yes_no_optional'),
    'long_distance':         ('long_distance_ids',       'yes_no_optional'),
    'relationship_status':   ('relationship_status_ids', 'relationship_status'),
    'has_kids':              ('has_kids_ids',            'yes_no_optional'),
    'wants_kids':            ('wants_kids_ids',          'yes_no_maybe'),
    'exercise':              ('exercise_ids',            'frequency'),
    'religion':              ('religion_ids',            'religion'),
    'star_sign':             ('star_sign_ids',           'star_sign'),
}


async def post_search_filter(
    req: t.PostSearchFilter,
    s: t.SessionInfo,
) -> tuple[str, int] | None:
    [field_name] = req.__pydantic_fields_set__
    field_value = req.dict()[field_name]

    # Modify `field_value` for certain `field_name`s
    if field_name in ['age', 'height', 'two_way_filters']:
        field_value = json.dumps(field_value)

    params = dict(
        person_id=s.person_id,
        field_value=field_value,
    )

    if field_name in _ENUM_SEARCH_FILTER_FIELDS:
        column, lookup = _ENUM_SEARCH_FILTER_FIELDS[field_name]
        params['expected_count'] = len(set(field_value))

        q = f"""
        UPDATE search_preference SET {column} = t.ids
        FROM (
            SELECT
                COALESCE(array_agg(id ORDER BY id), ARRAY[]::SMALLINT[]) AS ids,
                count(*) AS n
            FROM {lookup}
            WHERE name = ANY(%(field_value)s)
        ) AS t
        WHERE person_id = %(person_id)s
        AND t.n = %(expected_count)s
        """
    elif field_name == 'age':
        q = """
        UPDATE search_preference SET
            min_age = (json_data->>'min_age')::SMALLINT,
            max_age = (json_data->>'max_age')::SMALLINT
        FROM to_json(%(field_value)s::json) AS json_data
        WHERE person_id = %(person_id)s
        """
    elif field_name == 'height':
        q = """
        UPDATE search_preference SET
            min_height_cm = (json_data->>'min_height_cm')::SMALLINT,
            max_height_cm = (json_data->>'max_height_cm')::SMALLINT
        FROM to_json(%(field_value)s::json) AS json_data
        WHERE person_id = %(person_id)s
        """
    elif field_name == 'furthest_distance':
        q = """
        UPDATE search_preference SET distance = %(field_value)s
        WHERE person_id = %(person_id)s
        """
    elif field_name == 'same_country_only':
        q = """
        UPDATE search_preference SET same_country_only = %(field_value)s
        WHERE person_id = %(person_id)s
        """
    elif field_name == 'last_online':
        q = """
        UPDATE search_preference SET last_online_id = last_online.id
        FROM last_online
        WHERE last_online.name = %(field_value)s
        AND person_id = %(person_id)s
        """
    elif field_name == 'sort_by':
        q = """
        UPDATE search_preference SET sort_by_id = sort_by.id
        FROM sort_by
        WHERE sort_by.name = %(field_value)s
        AND person_id = %(person_id)s
        """
    elif field_name == 'people_you_messaged':
        q = """
        UPDATE search_preference SET show_messaged = yes_no.name = 'Yes'
        FROM yes_no
        WHERE yes_no.name = %(field_value)s
        AND person_id = %(person_id)s
        """
    elif field_name == 'people_you_skipped':
        q = """
        UPDATE search_preference SET show_skipped = yes_no.name = 'Yes'
        FROM yes_no
        WHERE yes_no.name = %(field_value)s
        AND person_id = %(person_id)s
        """
    elif field_name == 'reply_rate':
        q = """
        UPDATE search_preference SET min_reply_percentage = %(field_value)s
        WHERE person_id = %(person_id)s
        """
    elif field_name == 'two_way_filters':
        two_way_updates = ',\n'.join(
            f"            two_way_{key} = "
            f"COALESCE((json_data->>'{key}')::BOOLEAN, two_way_{key})"
            for key in TWO_WAY_FILTER_KEYS
        )

        q = f"""
        UPDATE search_preference SET
{two_way_updates}
        FROM to_json(%(field_value)s::json) AS json_data
        WHERE person_id = %(person_id)s
        """
    else:
        return f'Invalid field name {field_name}', 400

    async with person_tx(s.person_id) as tx:
        await tx.execute(q, params)

        if tx.rowcount != 1:
            return f'Invalid value for {field_name}', 400

    return None

async def post_search_filter_answer(
    req: t.PostSearchFilterAnswer,
    s: t.SessionInfo,
) -> r.SearchFilterAnswers | tuple[dict[str, str], int]:
    error = f'You can’t set more than {MAX_SEARCH_FILTER_ANSWERS} Q&A filters'

    params = dict(
        person_id=s.person_id,
        question_id=req.question_id,
        answer=req.answer,
        accept_unanswered=req.accept_unanswered,
    )

    q = (
        Q_DELETE_SEARCH_FILTER_ANSWER
        if req.answer is None
        else Q_UPSERT_SEARCH_FILTER_ANSWER)

    async with person_tx(s.person_id) as tx:
        answer = (await tx.require_one(q, params)).get('j')
        if answer is None:
            return dict(error=error), 400
        else:
            return r.SearchFilterAnswers(answer=answer)


async def get_search_clubs(
    s: t.SessionInfo | None,
    search_str: str,
) -> list[r.Club]:
    search_string = t.parse_club_name(search_str)

    if search_string is not None:
        q = Q_SEARCH_CLUBS
    elif search_str.strip():
        return []
    elif s is not None:
        async with api_tx('READ COMMITTED') as tx:
            return await suggested_clubs(tx, s.person_id)
    else:
        q = Q_TOP_CLUBS

    params = dict(
        person_id=s.person_id if s else None,
        search_string=search_string,
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(q, params)
        return [r.Club(**row) for row in await row_tx.fetchall()]

async def post_join_club(
    req: t.PostJoinClub,
    s: t.SessionInfo,
) -> r.SuggestedClubs | tuple[str, int]:
    params = dict(
        person_id=s.person_id,
        club_name=req.name,
        update_event=True,
    )

    async with person_tx(s.person_id) as tx:
        row_tx = await tx.execute(Q_JOIN_CLUB, params)
        if not await row_tx.fetchall():
            return f"Couldn't join {req.name}", 400
        return r.SuggestedClubs(
            suggested_clubs=await refreshed_suggested_clubs(tx, s.person_id))

async def post_leave_club(
    req: t.PostLeaveClub,
    s: t.SessionInfo,
) -> r.SuggestedClubs:
    params = dict(
        person_id=s.person_id,
        club_name=req.name,
    )

    async with person_tx(s.person_id) as tx:
        await tx.execute(Q_LEAVE_CLUB, params)
        return r.SuggestedClubs(
            suggested_clubs=await refreshed_suggested_clubs(tx, s.person_id))

async def post_spotify_authorize(
    req: t.PostSpotifyAuthorize,
    s: t.SessionInfo,
) -> r.SpotifyAuthorization | tuple[str, int]:
    state = f'{secrets.token_urlsafe(32)}.{req.redirect_target}'

    params = dict(
        state=state,
        person_id=s.person_id,
    )

    async with api_tx() as tx:
        await tx.execute(Q_INSERT_SPOTIFY_OAUTH_STATE, params)
        row = await tx.fetchone()

    if row is None:
        return 'Requires the spotify-tester role', 403

    return r.SpotifyAuthorization(authorize_url=build_authorize_url(state))

async def post_disconnect_spotify(s: t.SessionInfo) -> None:
    params = dict(person_id=s.person_id)

    async with api_tx() as tx:
        await tx.execute(Q_DISCONNECT_SPOTIFY, params)

async def get_update_notifications(
    token: str,
    type: t.NotificationType,
    frequency: str,
) -> str | tuple[str, int]:
    params = dict(
        person_uuid=person_uuid_from_token(token),
        frequency=frequency,
    )

    queries: list[tuple[str, Literal['intro', 'chat', 'visitor']]]
    if type == 'Intros':
        queries = [(Q_UPDATE_INTROS_NOTIFICATIONS, 'intro')]
    elif type == 'Chats':
        queries = [(Q_UPDATE_CHATS_NOTIFICATIONS, 'chat')]
    elif type == 'Visitors':
        queries = [(Q_UPDATE_VISITORS_NOTIFICATIONS, 'visitor')]
    else:
        queries = [
            (Q_UPDATE_INTROS_NOTIFICATIONS, 'intro'),
            (Q_UPDATE_CHATS_NOTIFICATIONS, 'chat'),
            (Q_UPDATE_VISITORS_NOTIFICATIONS, 'visitor'),
        ]

    async with api_tx('READ COMMITTED') as tx:
        query_results = []
        for q, kind in queries:
            query_results.append((await tx.require_one(q, params))['ok'])
            await tx.execute(reschedule_notification_sql(
                kind, '(SELECT id FROM person WHERE uuid = %(person_uuid)s)'),
                params)

    if all(query_results):
        return (
            f"✅ "
            f"<b>{type}</b> notification frequency set to "
            f"<b>{frequency}</b>")
    else:
        return 'Invalid token or notification frequency', 400

async def post_unsubscribe(token: str) -> tuple[str, int] | None:
    person_uuid = person_uuid_from_token(token)
    if person_uuid is None:
        return 'Invalid token', 400

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_UNSUBSCRIBE, dict(person_uuid=person_uuid))

    return None

async def post_verification_selfie(
    req: t.PostVerificationSelfie,
    s: t.SessionInfo,
) -> tuple[str, int] | None:
    await reject_rude_or_banned('base64_file', req)
    await load_image(req.base64_file)

    base64 = req.base64_file.base64
    image = req.base64_file.image
    top = req.base64_file.top
    left = req.base64_file.left
    hash = req.base64_file.md5_hash

    crop_size = CropSize(top=top, left=left)
    photo_uuid = secrets.token_hex(32)

    params_ok = dict(
        person_id=s.person_id,
        photo_uuid=photo_uuid,
        photo_hash=hash,
        liveness_confidence=None,
        expected_previous_status=None,
    )

    params_bad = dict(
        person_id=s.person_id,
        status='failure',
        message=V_REUSED_SELFIE,
        expected_previous_status=None,
    )

    async with person_tx(s.person_id) as tx:
        row_tx = await tx.execute(Q_INSERT_VERIFICATION_PHOTO_HASH, params_ok)
        if await row_tx.fetchall():
            await tx.execute(Q_DELETE_VERIFICATION_JOB, params_ok)
            await tx.execute(Q_INSERT_VERIFICATION_JOB, params_ok)
        else:
            await tx.execute(Q_UPDATE_VERIFICATION_JOB, params_bad)

    try:
        await put_image_in_object_store(
            photo_uuid, req.base64_file, crop_size, sizes=[450])
    except Exception:
        logger.exception('Upload failed')
        return '', 500

    return None

async def post_verify(s: t.SessionInfo) -> None:
    params = dict(
        person_id=s.person_id,
        status='queued',
        message=V_QUEUED,
        expected_previous_status='uploading-photo',
    )

    async with api_tx() as tx:
        await tx.execute(Q_UPDATE_VERIFICATION_JOB, params)

async def get_check_verification(
    s: t.SessionInfo,
) -> r.Verification | tuple[str, int]:
    async with api_tx() as tx:
        await tx.execute(Q_CHECK_VERIFICATION, dict(person_id=s.person_id))
        row = await tx.fetchone()

    if not row:
        return '', 400

    return r.Verification(**row)

@redis_cache(ttl=60 * 60)
async def _related_clubs(club_name: str) -> list[Row]:
    async with api_tx('READ COMMITTED') as tx:
        row = await tx.require_one(Q_RELATED_CLUBS, dict(club_name=club_name))
        return row['related_clubs']

async def _club_members(tx: Tx, params: psycopg.abc.Params) -> list[Row]:
    await tx.execute(Q_CLUB_MEMBERS_FIRST_RANK, params)
    first_rank = await tx.fetchall()
    if len(first_rank) == CLUB_CARD_MEMBERS:
        return first_rank

    await tx.execute(Q_CLUB_MEMBERS, params)
    return await tx.fetchall()

async def get_club_card(s: t.SessionInfo, q: t.ClubCardQuery) -> r.ClubCard:
    related_clubs = await _related_clubs(q.name)

    async with api_tx('READ COMMITTED') as tx:
        card = await tx.require_one(
            Q_CLUB_COUNT_MEMBERS, dict(club_name=q.name))
        searcher = await tx.require_one(
            Q_SEARCHER, dict(searcher_person_id=s.person_id))

        members = await _club_members(tx, dict(
            searcher_person_id=s.person_id,
            searcher_personality=row_vector(searcher, 'personality'),
            searcher_answer_vector=row_vector(searcher, 'answer_vector'),
            searcher_answer_vector_weight=row_float(
                searcher, 'answer_vector_weight'),
            searcher_verification_level_id=row_int(
                searcher, 'verification_level_id'),
            club_name=q.name,
        ))

        return r.ClubCard(
            related_clubs=[r.Club(**club) for club in related_clubs],
            members=[r.ClubMember(**member) for member in members],
            **card,
        )

@AsyncLruCache(maxsize=2048)
async def get_club(name: str, ttl_hash: object = None) -> r.ClubPage | None:
    club_name = t.parse_club_name(name)
    if club_name is None:
        return None

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_CLUB_PAGE_READ, dict(club_name=club_name))
        row = await row_tx.fetchone()

    if not row:
        return None

    return r.ClubPage(
        description=row['description'],
        top_answers=row['top_answers'],
        related_clubs=[
            r.Club(**club) for club in await _related_clubs(club_name)],
        **row['stats_json'],
    )

@redis_cache(ttl=60)
async def _club_stats(club_name: str) -> Row:
    async with api_tx('READ COMMITTED') as tx:
        return await tx.require_one(
            Q_STATS_BY_CLUB_NAME, dict(club_name=club_name))

@redis_cache(ttl=60)
async def _minutely_stats() -> Row:
    async with api_tx('READ COMMITTED') as tx:
        return await tx.require_one(Q_MINUTELY_STATS)

@redis_cache(ttl=60 * 60)
async def _hourly_stats() -> Row:
    async with api_tx('READ COMMITTED') as tx:
        return await tx.require_one(Q_HOURLY_STATS)

async def get_stats(club_name: str | None) -> r.Stats | r.ClubStats:
    if club_name:
        return r.ClubStats(**await _club_stats(club_name))

    return r.Stats(**await _minutely_stats(), **await _hourly_stats())

async def get_admin_ban_link(token: str) -> str | tuple[str, int]:
    params = dict(token=token)

    err_invalid_token = (
        'Invalid token. User might have already been banned', 401)

    try:
        async with api_tx() as tx:
            row_tx = await tx.execute(
                Q_ADMIN_TOKEN_TO_UUID,
                params,
            )
            row = await row_tx.fetchone()
            if row is None:
                raise TypeError()
            person_uuid = row['person_uuid']
    except TypeError:
        return err_invalid_token

    try:
        async with api_tx('READ COMMITTED') as tx:
            row_tx = await tx.execute(Q_CHECK_ADMIN_BAN_TOKEN, params)
            rows = await row_tx.fetchall()
    except psycopg.errors.InvalidTextRepresentation:
        return err_invalid_token

    if rows:
        link = f'https://api.duolicious.app/admin/ban/{token}'
        return f'<a href="{link}">Click to confirm. Token: {token}</a>'
    else:
        return err_invalid_token

async def get_admin_ban(token: str) -> str | tuple[str, int]:
    rows = await delete_or_ban_account(s=None, admin_ban_token=token)

    if isinstance(rows, tuple):
        return rows
    elif rows:
        return f'Banned {[dict(row) for row in rows]}'
    else:
        return 'Ban failed; User already banned or token invalid', 401

async def get_admin_confirmation_link(
    token: UUID,
    action: Literal['shadow-ban', 'mark-safe'],
) -> str | tuple[str, int]:
    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_ADMIN_TOKEN_TO_UUID, dict(token=token))
        row = await row_tx.fetchone()

    if row is None:
        return 'Invalid token', 401

    link = f'https://api.duolicious.app/admin/{action}/{token}'
    return f'<a href="{link}">Click to confirm. Token: {token}</a>'

async def get_admin_shadow_ban(token: UUID) -> str | tuple[str, int]:
    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_ADMIN_TOKEN_TO_UUID, dict(token=token))
        row = await row_tx.fetchone()

        if row is None:
            return 'Invalid token', 401

        banned_ids = await shadow_ban(tx, row['person_uuid'], 'human')

    await count_network_activity('shadow_bans', banned_ids)

    if not banned_ids:
        return 'Shadow ban failed; User already shadow-banned', 409

    return f'Shadow-banned {row["person_uuid"]}'

async def get_admin_mark_safe(token: UUID) -> str | tuple[str, int]:
    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_MARK_SAFE, dict(token=token))
        row = await row_tx.fetchone()

    if row is None:
        return 'Invalid token', 401

    return f'Marked {row["person_uuid"]} as safe'

async def get_admin_delete_photo_link(token: str) -> str | tuple[str, int]:
    params = dict(token=token)

    try:
        async with api_tx('READ COMMITTED') as tx:
            await tx.execute(Q_CHECK_ADMIN_DELETE_PHOTO_TOKEN, params)
            rows = await tx.fetchall()
    except psycopg.errors.InvalidTextRepresentation:
        return 'Invalid token', 401

    if rows:
        link = f'https://api.duolicious.app/admin/delete-photo/{token}'
        return f'<a href="{link}">Click to confirm. Token {token}</a>'
    else:
        return 'Invalid token', 401

async def get_admin_delete_photo(token: str) -> str | tuple[str, int]:
    params = dict(token=token)

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_ADMIN_DELETE_PHOTO, params)
        rows = await row_tx.fetchall()
        tx.attribute(int(row['person_id']) for row in rows)

        if rows:
            params = dict(person_id=rows[0]['person_id'])
            await tx.execute(Q_UPDATE_VERIFICATION_LEVEL, params)

    if rows:
        return f'Deleted photo {rows}'
    else:
        return 'Photo deletion failed', 401

async def get_export_data_token(s: t.SessionInfo) -> r.ExportDataToken:
    params = dict(person_id=s.person_id)

    async with api_tx() as tx:
        return r.ExportDataToken(
            **await tx.require_one(Q_INSERT_EXPORT_DATA_TOKEN, params))

async def get_export_data(token: UUID) -> Response | tuple[str, int]:
    token_params = dict(token=token)

    # Fetch data from database
    async with api_tx('read committed') as tx:
        row_tx = await tx.execute(Q_CHECK_EXPORT_DATA_TOKEN, token_params)
        params = await row_tx.fetchone()

    if not params:
        return 'Invalid token. Link might have expired.', 401

    async with api_tx('read committed') as tx:
        await tx.execute('SET LOCAL statement_timeout = 30000') # 30 seconds
        raw_data = (await tx.require_one(Q_EXPORT_API_DATA, params))['j']

    person_id = row_int_or_none(params, 'person_id')

    search_filters = await get_search_filters_by_person_id(
        person_id=person_id,
    )

    # Redact sensitive fields
    for person in raw_data['person']:
        del person['id_salt']

    # Add a human-readable timestamp derived from the message id. The message
    # text itself is exported verbatim via the `body` column.
    for row in raw_data['mam_message'] or []:
        row['timestamp'] = datetime.fromtimestamp(
            (row['id'] >> 8) / 1_000_000,
            tz=timezone.utc,
        ).isoformat()

    # Return the result
    exported_dict = dict(
        raw_data=raw_data,
        search_filters=search_filters,
    )

    exported_string = json.dumps(exported_dict, indent=2)

    exported_bytes = exported_string.encode()

    return Response(
        content=exported_bytes,
        media_type='text/json',
        headers={
            'Content-Disposition': 'attachment; filename="export.json"',
        },
    )
