from serviceshared.antiabuse.sql import BOT_ACCOUNT_SQL, safe_violations_sql

Q_SELECT_UNMODERATED_PERSON_ABOUT = f"""
WITH bot_account AS ({BOT_ACCOUNT_SQL})
SELECT
    bot_account.uuid::TEXT AS subject_uuid,
    person.uuid::TEXT AS object_uuid,
    person.about AS about,
    ARRAY(
        {safe_violations_sql('person.id', 'profile reporter')}
    )::TEXT[] AS safe_violations
FROM
    person
JOIN
    unmoderated_person
ON
    person.id = unmoderated_person.person_id
CROSS JOIN
    bot_account
WHERE
    unmoderated_person.trait = 'about'
AND
    person.shadow_banned_at IS NULL
"""

Q_DELETE_UNMODERATED_PERSON = """
DELETE FROM
    unmoderated_person
USING
    person
WHERE
    person.id = unmoderated_person.person_id
AND
    person.uuid = %(uuid)s
AND
    person.about = %(about)s
"""
