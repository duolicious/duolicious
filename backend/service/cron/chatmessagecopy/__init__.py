import asyncio
import logging
import random
import time

from serviceshared.database import api_tx, row_bool, row_int
from service.cron.chatmessagecopy.sql import (
    Q_COPY_BATCH,
    Q_POSITION,
    Q_SET_FINISHED,
    Q_SET_POSITION,
)
from service.cron.cronutil import MAX_RANDOM_START_DELAY

logger = logging.getLogger(__name__)

PAUSE_SECONDS = 0.1
RETRY_SECONDS = 5
LOG_SECONDS = 60


async def _copy_batch() -> str | None:
    async with api_tx('READ COMMITTED') as tx:
        await tx.execute('SET LOCAL statement_timeout = 60000')
        await tx.execute('SET LOCAL lock_timeout = 500')

        position = await tx.require_one(Q_POSITION)

        if row_bool(position, 'finished'):
            return None

        await tx.execute(Q_COPY_BATCH, position)
        new_position = await tx.fetchone()

        if new_position is None:
            await tx.execute(Q_SET_FINISHED)
            return None

        await tx.execute(Q_SET_POSITION, new_position)

    return (
        f"person {row_int(new_position, 'person_id')}"
        f" of {row_int(position, 'last_person_id')}"
    )


async def copy_chat_messages() -> None:
    await asyncio.sleep(random.randint(0, MAX_RANDOM_START_DELAY))

    next_log = 0.0

    while True:
        try:
            progress = await _copy_batch()
        except Exception as e:
            logger.warning(f'chat_message: retrying a batch after {e!r}')
            await asyncio.sleep(RETRY_SECONDS)
            continue

        if progress is None:
            logger.info('chat_message: all messages are copied')
            return

        if time.monotonic() >= next_log:
            logger.info(f'chat_message: copied messages up to {progress}')
            next_log = time.monotonic() + LOG_SECONDS

        await asyncio.sleep(PAUSE_SECONDS)
