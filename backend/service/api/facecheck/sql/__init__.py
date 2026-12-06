Q_QUEUE_FACE_CHECK_JOB = """
WITH queued_job AS (
    UPDATE
        verification_job
    SET
        status = 'queued',
        message = %(message)s
    WHERE
        photo_uuid = %(photo_uuid)s
    RETURNING
        1
)
INSERT INTO undeleted_photo (
    uuid
)
SELECT
    %(photo_uuid)s
WHERE
    NOT EXISTS (SELECT 1 FROM queued_job)
ON CONFLICT DO NOTHING
"""
