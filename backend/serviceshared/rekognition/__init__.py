import boto3

from serviceshared.duoenv.shared import (
    LIVENESS_AWS_ACCESS_KEY_ID,
    LIVENESS_AWS_SECRET_ACCESS_KEY,
    LIVENESS_ENDPOINT_URL,
    LIVENESS_REGION,
)

_client_kwargs = dict(
    region_name=LIVENESS_REGION,
    endpoint_url=LIVENESS_ENDPOINT_URL,
    aws_access_key_id=LIVENESS_AWS_ACCESS_KEY_ID,
    aws_secret_access_key=LIVENESS_AWS_SECRET_ACCESS_KEY,
)

rekognition = boto3.client('rekognition', **_client_kwargs)
sts = boto3.client('sts', **_client_kwargs)
