from serviceshared.antiabuse.requireverification import (
    require_age_verification,
    require_verification_level,
)
from serviceshared.database import (
    Row,
    Tx,
    api_tx,
    row_bool,
    row_int,
    row_str,
    row_str_list,
    row_str_or_none,
    row_value,
)
from serviceshared.antiabuse.sql import (
    Q_LAST_MESSAGES,
    Q_MAKE_REPORT,
    Q_INSERT_SKIPPED,
    Q_TRUSTWORTHY_REPORTS,
    Q_SHADOW_BAN,
    ReportSource,
    Violation,
)
from serviceshared.antiabuse.networkactivity.count import (
    count_network_activity,
)
from serviceshared.antiabuse.lodgereport.constants import (
    PRIMARY_REPORT_EMAIL,
    REPORT_EMAILS,
    SHADOW_BAN_REPORT_THRESHOLD,
    TRUSTWORTHY_MIN_ACCOUNT_AGE_DAYS,
    TRUSTWORTHY_MIN_BIO_LENGTH,
    TRUSTWORTHY_MIN_PEOPLE_MESSAGED,
    TRUSTWORTHY_MIN_QUESTIONS_ANSWERED,
)
from serviceshared.smtp import aws_smtp
import logging
import threading
import html
import yaml
from io import StringIO
import re
import random
from collections.abc import Mapping, Sequence
from typing import Literal
from serviceshared.antiabuse.lodgereport.constants import EmailEntry

logger = logging.getLogger(__name__)

SHADOW_BANNED_VIOLATIONS: frozenset[Violation] = frozenset({
    'asking for money',
    'offering money',
})


def _repack_last_messages_in_place(
    last_messages: list[dict[str, object]],
) -> None:
    for i in range(len(last_messages)):
        m = last_messages[i]

        last_messages[i] = { row_str(m, 'sent_by'): row_value(m, 'body') }


def _obj_to_yaml_string(obj: object) -> str:
    class IndentDumper(yaml.Dumper):
        def increase_indent(
            self,
            flow: bool = False,
            indentless: bool = False,
        ) -> None:
            super(IndentDumper, self).increase_indent(flow, False)

    output = StringIO()
    yaml.dump(obj, output, indent=2, allow_unicode=True, Dumper=IndentDumper)
    return output.getvalue()


def _photo_links_to_html(photo_links: Sequence[str]) -> str:
    def link_to_html(photo_link: str) -> str:
        return f'''
            <img src="{photo_link}" style="max-width: 200px;
            max-height: 200px; width: auto; height: auto;
            border: 1px solid black;">
            '''

    return ''.join(
        link_to_html(l) + ('<br>' if ((i + 1) % 3 == 0 and i > 0) else '')
        for i, l in enumerate(photo_links)
    )


_ROLE_COLORS = {
    'Reporter': '#555555',
    'Accused': '#b00020',
    'Other person': '#0b57d0',
}


def _admin_link_html(label: str, link: str, token: str) -> str:
    return f"""
<p><b>{label}:</b></p>
<a href="https://api.duolicious.app/admin/{link}/{token}">
         https://api.duolicious.app/admin/{link}/{token}
</a>
"""


def _mark_safe_label(
    who: str,
    source: ReportSource,
    violations: Sequence[Violation],
) -> str:
    silenced = (
        f" and stop automod for future [{source}] claims of: "
        f"{', '.join(violations)}"
        if violations else '')

    return f'Mark {who} as safe: lift any shadow ban, undo automod{silenced}'


def _person_html(
    person: Mapping[str, object],
    source: ReportSource,
    violations: Sequence[Violation],
) -> str:
    role = row_str(person, 'role')
    token = row_str(person, 'token')
    color = _ROLE_COLORS[role]
    who = f"{role.upper()} ({html.escape(row_str(person, 'name'))})"

    links = [
        _admin_link_html(f'Ban {who} for one month', 'ban-link', token),
        _admin_link_html(f'Shadow-ban {who}', 'shadow-ban-link', token),
        *([_admin_link_html(
            _mark_safe_label(who, source, violations),
            'mark-safe-link',
            token,
        )] if role == 'Accused' else []),
    ]

    return f"""
<div style="border: 2px solid {color}; border-left-width: 12px;
    padding: 0 12px 12px 12px; margin: 24px 0;">

<h2 style="color: {color};">{who}</h2>

<pre>
{html.escape(_obj_to_yaml_string(person))}
</pre>

<p><b>Images of {who}:</b></p>
{_photo_links_to_html(row_str_list(person, 'photo_links'))}
{''.join(links)}
</div>
"""


def report_template(
    report_obj: Sequence[Mapping[str, object]],
    reason: str,
    last_messages: list[dict[str, object]],
    source: ReportSource,
    violations: Sequence[Violation],
) -> str:
    _repack_last_messages_in_place(last_messages)

    safe_reason = html.escape(reason)
    safe_last_messages = html.escape(_obj_to_yaml_string(last_messages))

    people_html = ''.join(
        _person_html(person, source, violations) for person in report_obj)

    return f"""
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Report</title>
</head>
<body>

{people_html}

<p><b>Messages:</b></p>
<pre>
{safe_last_messages}
</pre>


<p><b>Reporter's reason:</b></p>
<pre>
{safe_reason}
</pre>

</body>
</html>
"""


def _sample_email_addresses(email_entries: Sequence[EmailEntry]) -> str:
    # Extract the emails and their respective weights from the list of EmailEntry instances
    emails = [entry.email for entry in email_entries]
    weights = [entry.count for entry in email_entries]

    # Use random.choices() to perform weighted sampling and return a single email
    sampled_email = random.choices(emails, weights=weights, k=1)[0]  # Get the first item from the result

    return sampled_email


def report_subject(
    report_obj: Sequence[Mapping[str, object]],
    source: ReportSource,
    violations: Sequence[Violation],
) -> str:
    reporter, *_, accused = report_obj

    state = row_str_or_none(accused, 'moderation')
    is_underage = 'underage' in violations
    is_ordinary = source == 'member report' and not state and not is_underage

    return ''.join([
        f"Report: ({row_int(accused, 'times_reported')})",
        f" {row_int(reporter, 'id')} - {row_int(accused, 'id')}",
        '' if is_ordinary else f' [{source}]',
        f' [{state}]' if state else '',
        ' [underage]' if is_underage else '',
    ])


def _send_report_email(
    reason: str,
    report_obj: Sequence[Mapping[str, object]],
    last_messages: list[dict[str, object]],
    source: ReportSource,
    violations: Sequence[Violation],
) -> None:
    report_email = _sample_email_addresses(REPORT_EMAILS)

    try:
        aws_smtp.send(
            subject=report_subject(
                report_obj=report_obj,
                source=source,
                violations=violations,
            ),
            body=report_template(
                report_obj=report_obj,
                reason=reason,
                last_messages=last_messages,
                source=source,
                violations=violations,
            ),
            to_addr=report_email,
            from_addr=PRIMARY_REPORT_EMAIL,
        )
    except:
        logger.exception('Sending report email failed')


async def lodge_report(
    subject_uuid: str,
    object_uuid: str,
    reason: str,
    source: ReportSource,
    violations: Sequence[Violation],
    messages: list[dict[str, object]] | None,
    other_uuid: str | None = None,
) -> None:
    params = dict(
        subject_uuid=subject_uuid,
        object_uuid=object_uuid,
        other_uuid=other_uuid,
        reason=reason,
        source=source,
        violations=list(violations),
    )

    async with api_tx() as tx:
        last_messages = messages or await (await tx.execute(Q_LAST_MESSAGES, params=params)).fetchall()

        report_obj = await (await tx.execute(Q_MAKE_REPORT, params=params)).fetchall()

    # Fire-and-forget: the blocking SMTP send runs on its own thread so the
    # report request returns without waiting on email delivery.
    threading.Thread(
        target=_send_report_email,
        kwargs=dict(
            report_obj=report_obj,
            reason=reason,
            last_messages=last_messages,
            source=source,
            violations=violations,
        )
    ).start()


def _reason_matches(detection_pattern: str, reason: str) -> bool:
    clean_reason = ' '.join(re.sub('[^0-9a-zA-Z]+', ' ', reason).split())

    return bool(re.search(rf'\b({detection_pattern})\b', clean_reason, re.I))


def is_bot_report(reason: str) -> bool:
    return _reason_matches(
        r'fake|(cat\s*fish(ing)?)|scam|scammer|spam|spammer|bot|clanker|'
        r'not real|impersonating|impersonation',
        reason,
    )


def is_underage_report(reason: str) -> bool:
    return _reason_matches(
        r'minors?|under ?aged?|under (the age of )?(18|eighteen)|'
        r'(not|isn ?t|aren ?t|ain ?t) (even )?(18|eighteen|an adult)|'
        r'too young|child|kid|teens?|teenagers?|high ?school|'
        r'(is|s|are|re|am|m|im|be|aged?) (actually |only |just |really )?1[0-7]'
        r'(?! (min|minutes?|hours?|days?|weeks?|months?|years?|times|km|'
        r'miles?|cm|feet|ft|inches|kg|lbs?|pounds))|'
        r'1[0-7] ?(yo|y o|(years?|yrs?) old)',
        reason,
    )


def claimed_violations(reason: str) -> list[Violation]:
    claims: dict[Violation, bool] = {
        'underage': is_underage_report(reason),
        'fake': is_bot_report(reason),
    }

    return [violation for violation, is_claimed in claims.items() if is_claimed]


def _should_shadow_ban(
    has_gold: bool,
    trustworthy_report_reasons: list[str],
) -> bool:
    if has_gold:
        return False

    bot_report_count = sum(
        1 for reason in trustworthy_report_reasons if is_bot_report(reason)
    )

    return bot_report_count >= SHADOW_BAN_REPORT_THRESHOLD


async def shadow_ban(
    tx: Tx,
    object_uuid: str,
    shadow_banned_by: Literal['human', 'model'],
) -> list[int]:
    cur = await tx.execute(
        Q_SHADOW_BAN,
        params=dict(object_uuid=object_uuid, shadow_banned_by=shadow_banned_by))

    return [row['id'] for row in await cur.fetchall()]


async def _automod_shadow_ban(
    tx: Tx,
    object_uuid: str,
    reason: str,
    violations: Sequence[Violation],
) -> list[int]:
    if SHADOW_BANNED_VIOLATIONS.intersection(violations):
        return await shadow_ban(tx, object_uuid, 'model')

    if not reason:
        return []

    row = await tx.require_one(
        Q_TRUSTWORTHY_REPORTS,
        params=dict(
            object_uuid=object_uuid,
            min_account_age_days=TRUSTWORTHY_MIN_ACCOUNT_AGE_DAYS,
            min_bio_length=TRUSTWORTHY_MIN_BIO_LENGTH,
            min_people_messaged=TRUSTWORTHY_MIN_PEOPLE_MESSAGED,
            min_questions_answered=TRUSTWORTHY_MIN_QUESTIONS_ANSWERED,
        ),
    )

    has_enough_bot_reports = _should_shadow_ban(
        has_gold=row_bool(row, 'has_gold'),
        trustworthy_report_reasons=row_str_list(
            row,
            'trustworthy_report_reasons',
        ),
    )

    if not has_enough_bot_reports:
        return []

    return await shadow_ban(tx, object_uuid, 'human')


async def _automod_require_verification(
    tx: Tx,
    trustworthy_report: Row | None,
    source: ReportSource,
    violations: Sequence[Violation],
) -> None:
    if trustworthy_report is None:
        return

    person_id = row_int(trustworthy_report, 'object_person_id')

    if 'underage' in violations:
        await require_age_verification(tx, person_id, source)

    if 'fake' in violations:
        await require_verification_level(
            tx, person_id, 'Basics only', source, 'fake')


async def skip_by_uuid(
    subject_uuid: str,
    object_uuid: str,
    reason: str,
    source: ReportSource,
    violations: Sequence[Violation],
    messages: list[dict[str, object]] | None = None,
    other_uuid: str | None = None,
) -> None:
    params = dict(
        subject_uuid=subject_uuid,
        object_uuid=object_uuid,
        reported=bool(reason),
        report_reason=reason or '',
        source=source,
    )

    async with api_tx('READ COMMITTED') as tx:
        await tx.execute(Q_INSERT_SKIPPED, params=params)
        await _automod_require_verification(
            tx, await tx.fetchone(), source, violations)

        banned_ids = await _automod_shadow_ban(
            tx, object_uuid, reason, violations)

    await count_network_activity('shadow_bans', banned_ids)

    if reason:
        await lodge_report(
            subject_uuid=subject_uuid,
            object_uuid=object_uuid,
            reason=reason,
            source=source,
            violations=violations,
            messages=messages,
            other_uuid=other_uuid,
        )
