from typing import Literal
from serviceshared.gold.sql import has_gold_sql

ReportSource = Literal[
    'member report', 'profile reporter', 'chat model', 'high-risk model']

Violation = Literal['underage', 'fake', 'asking for money', 'offering money']


def safe_violations_sql(person_id: str, source: ReportSource) -> str:
    return f"""
SELECT
    marked_safe.violation
FROM
    marked_safe
WHERE
    marked_safe.person_id = {person_id}
AND
    marked_safe.source = '{source}'
"""


TRUSTWORTHY_MIN_ACCOUNT_AGE_DAYS = 30
TRUSTWORTHY_MIN_BIO_LENGTH = 10
TRUSTWORTHY_MIN_PEOPLE_MESSAGED = 5
TRUSTWORTHY_MIN_QUESTIONS_ANSWERED = 10


def is_trustworthy_reporter_sql(reporter: str) -> str:
    return f"""
        (
            {reporter}.roles && ARRAY['admin', 'mod']
        OR
            {reporter}.shadow_banned_at IS NULL
        AND
            {reporter}.verification_level_id > 1
        AND
            {reporter}.sign_up_time
                <= now() - interval '{TRUSTWORTHY_MIN_ACCOUNT_AGE_DAYS} days'
        AND
            char_length({reporter}.about) >= {TRUSTWORTHY_MIN_BIO_LENGTH}
        AND
            {reporter}.count_answers >= {TRUSTWORTHY_MIN_QUESTIONS_ANSWERED}
        AND
            (
                SELECT
                    count(*)
                FROM
                    messaged
                WHERE
                    messaged.subject_person_id = {reporter}.id
            ) >= {TRUSTWORTHY_MIN_PEOPLE_MESSAGED}
        )
    """


BOT_ACCOUNT_SQL = """
SELECT
    uuid
FROM
    person
WHERE
    roles @> ARRAY['bot']
ORDER BY
    roles
LIMIT
    1
"""

Q_LAST_MESSAGES = """
WITH last_messages AS (
    SELECT
        mam_message.id AS id,
        CASE
        WHEN mam_message.direction = 'O'
            THEN 'reporter'
            ELSE 'accused'
        END AS sent_by,
        body
    FROM
        mam_message
    JOIN
        person
    ON
        person.id = mam_message.person_id
    AND
        person.uuid = %(subject_uuid)s
    WHERE
        mam_message.remote_bare_jid IN (
            %(subject_uuid)s::TEXT,
            %(object_uuid)s::TEXT
        )
    ORDER BY
        mam_message.id DESC
    LIMIT 25
)
SELECT
    sent_by,
    body
FROM
    last_messages
ORDER BY
    id
"""

Q_MAKE_REPORT = """
WITH object_person_id AS (
    SELECT
        id
    FROM
        person
    WHERE
        uuid = %(object_uuid)s
), subject_person_id AS (
    SELECT
        id
    FROM
        person
    WHERE
        uuid = %(subject_uuid)s
), other_person_id AS (
    SELECT
        id
    FROM
        person
    WHERE
        uuid = uuid_or_null(%(other_uuid)s::TEXT)
), token AS (
    INSERT INTO banned_person_admin_token (
        person_id,
        source,
        violations
    )
    VALUES
        (
            (SELECT id FROM subject_person_id),
            NULL::report_source,
            '{}'::violation[]
        ),
        (
            (SELECT id FROM object_person_id),
            %(source)s::report_source,
            %(violations)s::violation[]
        )
    UNION ALL
    SELECT
        id,
        NULL,
        '{}'
    FROM
        other_person_id
    RETURNING
        person_id,
        token
), photo_ban AS (
    INSERT INTO deleted_photo_admin_token (
        photo_uuid
    )
    SELECT
        uuid AS photo_uuid
    FROM
        photo
    JOIN
        token
    ON
        photo.person_id = token.person_id
    RETURNING
        photo_uuid,
        token
), photo_ban_with_id AS (
    SELECT
        photo_ban.photo_uuid AS uuid,
        token.person_id AS person_id,
        photo_ban.token AS token,
        photo.position AS position
    FROM
        photo_ban
    JOIN
        photo ON photo_ban.photo_uuid = photo.uuid
    JOIN
        token ON photo.person_id = token.person_id
)
SELECT
    CASE
        WHEN id = (SELECT id FROM subject_person_id)
        THEN 'Reporter'
        WHEN id = (SELECT id FROM object_person_id)
        THEN 'Accused'
        ELSE 'Other person'
    END AS role,
    id,
    uuid::TEXT,
    url_slug,
    location_long_friendly AS location,
    split_part(email, '@', 2) AS email_domain,
    (
        SELECT
            jsonb_object_agg(ip_address, asns)
        FROM (
            SELECT
                host(ip_address) AS ip_address,
                array_agg(DISTINCT asn) FILTER (WHERE asn IS NOT NULL) AS asns
            FROM duo_session
            LEFT JOIN LATERAL unnest(duo_session.asns) AS asn ON TRUE
            WHERE person_id = p.id
            AND ip_address IS NOT NULL
            AND session_expiry > NOW()
            AND signed_in_at IS NOT NULL
            GROUP BY ip_address
        ) AS ip_asns
    ) AS ip_addresses,
    count_answers,
    ARRAY(
        SELECT
            'https://user-images.duolicious.app/original-' || uuid || '.jpg'
        FROM photo
        WHERE photo.person_id = p.id
        ORDER BY position
    ) AS photo_links,
    ARRAY(
        SELECT
            uuid || ': https://api.duolicious.app/admin/delete-photo-link/' || photo_ban_with_id.token
        FROM photo_ban_with_id
        WHERE photo_ban_with_id.person_id = p.id
        ORDER BY position
    ) AS photo_deletion_links,
    EXTRACT(YEAR FROM AGE(date_of_birth))::int AS age,
    name,
    (
        select name from gender where id = gender_id
    ) AS gender,
    occupation,
    education,
    about,
    ARRAY(
        SELECT
            club_name
        FROM person_club
        WHERE person_id = p.id
    ) AS clubs,
    token::text,
    FLOOR(
        EXTRACT(epoch FROM age(now(), sign_up_time)) / 86400
    )::INT AS account_age_in_days,
    (
        SELECT
            count(*)
        FROM
            skipped
        WHERE
            reported
        AND
            object_person_id = p.id
    ) AS times_reported,
    (
        SELECT
            count(*)
        FROM
            skipped
        WHERE
            reported
        AND
            object_person_id = p.id
        AND
            created_at > NOW() - INTERVAL '1 day'
    ) AS times_reported_in_the_past_24_hours,
    ARRAY(
        SELECT
            report_reason
        FROM
            skipped
        WHERE
            reported
        AND
            object_person_id = p.id
        AND
            report_reason <> ''
    ) AS all_report_reasons,
    (
        SELECT
            name
        FROM
            verification_level
        WHERE
            verification_level.id = p.verification_level_id
    ) AS verification_level,
    CASE
        WHEN shadow_banned_at IS NOT NULL
        THEN 'shadow banned'
        WHEN pre_automod_verification_level_id IS NOT NULL
        THEN 'verification required'
    END AS moderation
FROM
    person AS p
JOIN
    token
ON
    token.person_id = p.id
ORDER BY
    (id = (SELECT id FROM subject_person_id)) DESC,
    (id = (SELECT id FROM object_person_id)) ASC
"""

Q_INSERT_SKIPPED = """
WITH subject_person_id AS (
    SELECT
        id
    FROM
        person
    WHERE
        uuid = uuid_or_null(%(subject_uuid)s::TEXT)
), object_person_id AS (
    SELECT
        id
    FROM
        person
    WHERE
        uuid = uuid_or_null(%(object_uuid)s::TEXT)
), inserted AS (
    INSERT INTO skipped (
        subject_person_id,
        object_person_id,
        reported,
        report_reason
    )
    SELECT
        subject_person_id.id,
        object_person_id.id,
        %(reported)s,
        %(report_reason)s
    FROM
        subject_person_id
    CROSS JOIN
        object_person_id
    ON CONFLICT DO NOTHING
)
SELECT
    1
FROM
    subject_person_id
CROSS JOIN
    object_person_id
"""

Q_REQUIRE_VERIFICATION = f"""
UPDATE
    person
SET
    pre_automod_verification_level_id = COALESCE(
        pre_automod_verification_level_id,
        required_verification_level_id
    ),
    required_verification_level_id = GREATEST(required_verification_level_id, 2)
WHERE
    uuid = uuid_or_null(%(object_uuid)s::TEXT)
AND EXISTS (
    SELECT
        1
    FROM
        person AS reporter
    WHERE
        reporter.uuid = uuid_or_null(%(subject_uuid)s::TEXT)
    AND
        {is_trustworthy_reporter_sql('reporter')}
)
AND EXISTS (
    SELECT unnest(%(violations)s::violation[])
    EXCEPT
    {safe_violations_sql('person.id', 'member report')}
)
"""

Q_TRUSTWORTHY_REPORTS = f"""
SELECT
    {has_gold_sql('object.id')} AS has_gold,
    ARRAY(
        SELECT
            skipped.report_reason
        FROM
            skipped
        JOIN
            person AS reporter
        ON
            reporter.id = skipped.subject_person_id
        WHERE
            skipped.object_person_id = object.id
        AND
            skipped.reported
        AND
            {is_trustworthy_reporter_sql('reporter')}
        AND
            'fake' NOT IN ({safe_violations_sql('object.id', 'member report')})
    ) AS trustworthy_report_reasons
FROM
    person AS object
WHERE
    object.uuid = uuid_or_null(%(object_uuid)s::TEXT)
"""

Q_SHADOW_BAN = f"""
UPDATE
    person
SET
    shadow_banned_at = now(),
    shadow_banned_by = %(shadow_banned_by)s
WHERE
    uuid = uuid_or_null(%(object_uuid)s::TEXT)
AND
    shadow_banned_at IS NULL
AND (
        %(shadow_banned_by)s::shadow_ban_source = 'human'
    OR
        %(shadow_banned_by)s::shadow_ban_source = 'model'
        AND NOT {has_gold_sql('person.id')}
)
RETURNING
    id
"""
