Q_BACKFILL_AGE_VERIFIED = """
UPDATE
    person
SET
    age_verified_at = now(),
    age_verification_required_at = NULL
FROM
    verification_job
WHERE
    verification_job.person_id = person.id
AND
    verification_job.age_checked
AND
    person.age_verified_at IS NULL
"""

Q_QUEUED_VERIFICATION_JOBS = """
SELECT
    verification_job.id,
    verification_job.person_id,
    verification_job.photo_uuid AS proof_uuid,
    ARRAY(
        SELECT
            uuid
        FROM
            photo
        WHERE
            photo.person_id = verification_job.person_id
        ORDER BY
            position
    ) AS claimed_uuids,
    (
        SELECT
            EXTRACT(YEAR FROM AGE(date_of_birth)) AS age
        FROM
            person
        WHERE
            person.id = verification_job.person_id
    ) AS claimed_age,
    (
        SELECT
            gender.name
        FROM
            person
        JOIN
            gender
        ON
            gender.id = person.gender_id
        WHERE
            person.id = verification_job.person_id
    ) AS claimed_gender,
    (
        SELECT
            ethnicity.name
        FROM
            person
        JOIN
            ethnicity
        ON
            ethnicity.id = person.ethnicity_id
        WHERE
            person.id = verification_job.person_id
        AND
            ethnicity.name <> 'Unanswered'
    ) AS claimed_ethnicity,
    verification_job.liveness_confidence,
    verification_job.kid_verification_id IS NOT NULL AS resumed_after_age_check,
    person.age_verified_at IS NOT NULL AS age_verified,
    person.age_verification_required_at IS NOT NULL AS age_verification_required,
    location.country_code,
    location.subdivision_code
FROM
    verification_job
JOIN
    person
ON
    person.id = verification_job.person_id
LEFT JOIN
    location
ON
    location.long_friendly = person.location_long_friendly
WHERE
    verification_job.status = 'queued'
"""

Q_SET_VERIFICATION_JOB_RUNNING = """
UPDATE
    verification_job
SET
    status = 'running',
    message = %(message)s
WHERE
    id = %(verification_job_id)s
"""

Q_SET_VERIFICATION_JOB_AGE_CHECK = """
UPDATE
    verification_job
SET
    status = 'age-check',
    message = %(message)s,
    raw_json = %(raw_json)s
WHERE
    id = %(verification_job_id)s
"""

Q_UPDATE_VERIFICATION_STATUS = """
WITH updated_verification_job AS (
    UPDATE
        verification_job
    SET
        status = %(status)s,
        message = %(message)s,
        raw_json = %(raw_json)s
    WHERE
        id = %(verification_job_id)s
    RETURNING
        person_id,
        status
), successful_verification_job AS (
    SELECT
        person_id,
        status
    FROM
        updated_verification_job
    WHERE
        status = 'success'
), updated_person AS (
    UPDATE
        person
    SET
        verification_level_id = (
            SELECT
                id
            FROM
                verification_level
            WHERE
                name = %(verification_level_name)s
        ),
        verified_age = %(verified_age)s,
        verified_gender = %(verified_gender)s,
        verified_ethnicity = %(verified_ethnicity)s
    WHERE
        id IN (SELECT person_id FROM successful_verification_job)
), updated_photo AS (
    UPDATE
        photo
    SET
        verified = (uuid = ANY(%(verified_uuids)s::TEXT[]))
    WHERE
        person_id IN (SELECT person_id FROM successful_verification_job)
)
SELECT 1
"""
