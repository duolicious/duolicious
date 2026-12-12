from serviceshared.database import api_tx, lock_people, row_int_list_or_none
from serviceshared.gold import sync_gold
from service.cron.garbagerecords.sql import *
from service.cron.cronutil import log_stacktrace, MAX_RANDOM_START_DELAY
import asyncio
import random
import logging

from serviceshared.duoenv.cron import GARBAGE_RECORDS_POLL_SECONDS

logger = logging.getLogger(__name__)

logger.info('Hello from cron module')

async def delete_garbage_records_once() -> None:
    async with api_tx('READ COMMITTED') as tx:
        owners = await tx.require_one(Q_SELECT_GARBAGE_OWNERS)
        await lock_people(tx, ids=owners['person_ids'])
        cur = await tx.execute(Q_DELETE_GARBAGE_RECORDS, owners)
        rows = await cur.fetchall()
        tx.attribute(
            int(person_id) for person_id in rows[0]['photo_person_ids'] or [])
        await sync_gold(
            tx, row_int_list_or_none(rows[0], 'expired_gold_person_ids') or [])

    try:
        count = rows[0]['count']
    except:
        count = 0

    if count:
        logger.info(f'Deleted {count} garbage record(s)')

async def delete_garbage_records_forever() -> None:
    await asyncio.sleep(random.randint(0, MAX_RANDOM_START_DELAY))
    while True:
        await log_stacktrace(delete_garbage_records_once)
        await asyncio.sleep(GARBAGE_RECORDS_POLL_SECONDS)
