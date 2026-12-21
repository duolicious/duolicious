import asyncio
import random

from service.cron.cronutil import log_stacktrace, MAX_RANDOM_START_DELAY
from serviceshared.duoenv.cron import ANSWER_VECTOR_POLL_SECONDS
from serviceshared.matching import answervector


async def build_answer_vectors_forever() -> None:
    await asyncio.sleep(random.randint(0, MAX_RANDOM_START_DELAY))
    while True:
        await log_stacktrace(answervector.backfill)
        await asyncio.sleep(ANSWER_VECTOR_POLL_SECONDS)
