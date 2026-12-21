Q_AGE_CHECK_JOB = """
SELECT
    verification_job.id,
    verification_job.kid_verification_id,
    person.date_of_birth,
    person.email,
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
    verification_job.person_id = %(person_id)s
AND
    verification_job.status = 'age-check'
"""

Q_SET_AGE_CHECK_ID = """
UPDATE
    verification_job
SET
    kid_verification_id = %(kid_verification_id)s
WHERE
    id = %(verification_job_id)s
AND
    status = 'age-check'
"""

Q_FINISH_AGE_CHECK = """
WITH finished_job AS (
    UPDATE
        verification_job
    SET
        status = %(status)s,
        message = %(message)s,
        age_checked = %(passed)s
    WHERE
        id = %(verification_job_id)s
    AND
        status = 'age-check'
    RETURNING
        person_id
)
UPDATE
    person
SET
    age_verified_at = now(),
    age_verification_required_at = NULL
FROM
    finished_job
WHERE
    person.id = finished_job.person_id
AND
    %(passed)s
"""
