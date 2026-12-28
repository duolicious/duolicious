import asyncio
import logging
import random

import psycopg

from serviceshared.database import API_CONNINFO, Row, row_bool, row_str
from service.cron.cronutil import MAX_RANDOM_START_DELAY
from service.cron.inboxuuids.sql import (
    CONCURRENT_INDEXES,
    Q_ADD_CONSTRAINTS,
    Q_DELETE_OWNERLESS,
    Q_DROP_OLD_PERSON_INDEX,
    Q_FILL_PAGE,
    Q_HAS_CONSTRAINTS,
    Q_HAS_UNFILLED,
    Q_INVALID_INDEXES,
    Q_IS_FINISHED,
    Q_OWNERLESS,
    Q_TRY_LOCK,
    VALIDATIONS,
)

logger = logging.getLogger(__name__)

PAGE_SIZE = 1000
RETRY_SECONDS = 5

_Connection = psycopg.AsyncConnection[Row]


async def _execute(
    conn: _Connection,
    query: str,
    params: psycopg.abc.Params | None = None,
) -> list[Row]:
    while True:
        try:
            cur = await conn.execute(query, params)
            return await cur.fetchall() if cur.description else []
        except (
            psycopg.errors.DeadlockDetected,
            psycopg.errors.LockNotAvailable,
            psycopg.errors.QueryCanceled,
        ) as e:
            logger.warning(f'Retrying after: {e}')
            await asyncio.sleep(RETRY_SECONDS)


async def _is_true(conn: _Connection, query: str) -> bool:
    [row] = await _execute(conn, query)
    return row_bool(row, 'result')


async def _set_timeouts(
    conn: _Connection,
    statement: str,
    lock: str,
) -> None:
    await conn.execute(f"SET statement_timeout = '{statement}'")
    await conn.execute(f"SET lock_timeout = '{lock}'")


async def _fill(conn: _Connection) -> None:
    params = dict(luser='', remote_bare_jid='', page_size=PAGE_SIZE)

    while rows := await _execute(conn, Q_FILL_PAGE, params):
        params |= dict(
            luser=row_str(rows[0], 'luser'),
            remote_bare_jid=row_str(rows[0], 'remote_bare_jid'),
        )


async def _create_indexes(conn: _Connection) -> None:
    invalid = await _execute(
        conn, Q_INVALID_INDEXES, dict(names=list(CONCURRENT_INDEXES)))

    for row in invalid:
        await conn.execute(
            f"DROP INDEX CONCURRENTLY {row_str(row, 'name')}")

    for definition in CONCURRENT_INDEXES.values():
        await conn.execute(f'CREATE {definition}')

    await conn.execute(Q_DROP_OLD_PERSON_INDEX)


async def _migrate(conn: _Connection) -> None:
    await conn.execute(
        "SET default_transaction_isolation = 'read committed'")
    await _set_timeouts(conn, statement='5min', lock='1s')

    while await _is_true(conn, Q_HAS_UNFILLED):
        await _fill(conn)

    logger.info('inbox: filled the UUID columns')

    await _set_timeouts(conn, statement='0', lock='0')
    await _create_indexes(conn)

    logger.info('inbox: created the UUID indexes')

    await _set_timeouts(conn, statement='0', lock='1s')

    if not await _is_true(conn, Q_HAS_CONSTRAINTS):
        await _execute(conn, Q_ADD_CONSTRAINTS)

    for row in await _execute(conn, Q_OWNERLESS):
        await _execute(conn, Q_DELETE_OWNERLESS, row)

    for validation in VALIDATIONS:
        await _execute(conn, validation)

    logger.info('inbox: finished moving to UUIDs')


async def _migrate_once() -> bool:
    async with await psycopg.AsyncConnection[Row].connect(
        API_CONNINFO,
        autocommit=True,
        row_factory=psycopg.rows.dict_row,
    ) as conn:
        if await _is_true(conn, Q_IS_FINISHED):
            return True

        [lock] = await _execute(conn, Q_TRY_LOCK)

        if not row_bool(lock, 'locked'):
            return False

        await _migrate(conn)
        return True


async def migrate_inbox_uuids() -> None:
    await asyncio.sleep(random.randint(0, MAX_RANDOM_START_DELAY))

    while True:
        try:
            if await _migrate_once():
                return
        except Exception:
            logger.exception('Moving inbox to UUIDs failed')

        await asyncio.sleep(RETRY_SECONDS)
