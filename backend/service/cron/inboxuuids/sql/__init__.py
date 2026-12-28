Q_TRY_LOCK = """
SELECT pg_try_advisory_lock(hashtext('inbox_uuids')) AS locked
"""

Q_IS_FINISHED = """
SELECT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'inbox_person_uuid_fkey'
    AND convalidated
) AS result
"""

Q_FILL_PAGE = r"""
WITH page AS (
    SELECT
        luser,
        remote_bare_jid
    FROM
        inbox
    WHERE
        (luser, remote_bare_jid) > (%(luser)s, %(remote_bare_jid)s)
    ORDER BY
        luser,
        remote_bare_jid
    LIMIT
        %(page_size)s
), unfilled AS (
    SELECT
        luser,
        remote_bare_jid,
        remote_bare_jid ~ '^[0-9]+@duolicious\.app$' AS is_numeric
    FROM
        inbox
    JOIN
        page
    USING
        (luser, remote_bare_jid)
    WHERE
        inbox.person_uuid IS NULL
    FOR UPDATE OF
        inbox
    SKIP LOCKED
), deleted AS (
    DELETE FROM
        inbox
    USING
        unfilled
    WHERE
        inbox.luser = unfilled.luser
    AND
        inbox.remote_bare_jid = unfilled.remote_bare_jid
    AND
        unfilled.is_numeric
), filled AS (
    UPDATE
        inbox
    SET
        person_uuid = inbox.luser::UUID,
        prospect_uuid = split_part(inbox.remote_bare_jid, '@', 1)::UUID
    FROM
        unfilled
    WHERE
        inbox.luser = unfilled.luser
    AND
        inbox.remote_bare_jid = unfilled.remote_bare_jid
    AND NOT
        unfilled.is_numeric
)
SELECT
    luser,
    remote_bare_jid
FROM
    page
ORDER BY
    luser DESC,
    remote_bare_jid DESC
LIMIT
    1
"""

Q_HAS_UNFILLED = """
SELECT EXISTS (
    SELECT 1 FROM inbox WHERE person_uuid IS NULL
) AS result
"""

CONCURRENT_INDEXES = {
    'idx__inbox__person_uuid__prospect_uuid':
        'UNIQUE INDEX CONCURRENTLY IF NOT EXISTS'
        ' idx__inbox__person_uuid__prospect_uuid'
        ' ON inbox(person_uuid, prospect_uuid)',
    'idx__inbox__person_uuid__timestamp':
        'INDEX CONCURRENTLY IF NOT EXISTS'
        ' idx__inbox__person_uuid__timestamp'
        ' ON inbox(person_uuid, timestamp)',
    'idx__inbox__person_uuid__box':
        'INDEX CONCURRENTLY IF NOT EXISTS'
        ' idx__inbox__person_uuid__box'
        ' ON inbox(person_uuid, box)',
    'uidx__person__uuid':
        'UNIQUE INDEX CONCURRENTLY IF NOT EXISTS'
        ' uidx__person__uuid'
        ' ON person(uuid)',
}

Q_INVALID_INDEXES = """
SELECT
    pg_class.relname AS name
FROM
    pg_index
JOIN
    pg_class
ON
    pg_class.oid = pg_index.indexrelid
WHERE
    NOT pg_index.indisvalid
AND
    pg_class.relname = ANY(%(names)s)
"""

Q_DROP_OLD_PERSON_INDEX = """
DROP INDEX CONCURRENTLY IF EXISTS idx__person__uuid
"""

Q_HAS_CONSTRAINTS = """
SELECT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inbox_person_uuid_fkey'
) AS result
"""

Q_ADD_CONSTRAINTS = """
ALTER TABLE inbox
    ADD CONSTRAINT inbox_person_uuid_not_null
        NOT NULL person_uuid NOT VALID,
    ADD CONSTRAINT inbox_prospect_uuid_not_null
        NOT NULL prospect_uuid NOT VALID,
    ADD CONSTRAINT inbox_person_uuid_fkey
        FOREIGN KEY (person_uuid) REFERENCES person(uuid)
        ON DELETE CASCADE NOT VALID
"""

Q_OWNERLESS = """
SELECT DISTINCT
    person_uuid
FROM
    inbox
WHERE NOT EXISTS (
    SELECT 1 FROM person WHERE person.uuid = inbox.person_uuid
)
"""

Q_DELETE_OWNERLESS = """
DELETE FROM inbox WHERE person_uuid = %(person_uuid)s
"""

VALIDATIONS = [
    'ALTER TABLE inbox VALIDATE CONSTRAINT inbox_person_uuid_not_null',
    'ALTER TABLE inbox VALIDATE CONSTRAINT inbox_prospect_uuid_not_null',
    'ALTER TABLE inbox VALIDATE CONSTRAINT inbox_person_uuid_fkey',
]
