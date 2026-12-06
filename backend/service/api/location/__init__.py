from serviceshared.database import api_tx
from service.api.async_lru_cache import AsyncLruCache
import json
import math
import os

_locations_json_file = os.path.join(
        os.path.dirname(__file__), '..', '..', '..',
        'locations', 'locations.json')

Q_SEARCH_LOCATIONS = """
WITH city_prefix_match AS (
    SELECT
        long_friendly,
        city
    FROM
        location
    WHERE
        starts_with(lower(city), lower(%(search_string)s))
    ORDER BY
        lower(city)
    LIMIT 50
), trigram_match AS (
    SELECT
        long_friendly,
        city
    FROM
        location
    WHERE
        lower(long_friendly) LIKE lower(%(first_character)s) || '%%'
    ORDER BY
        lower(long_friendly) <-> %(search_string)s
    LIMIT 50
)
SELECT
    long_friendly
FROM (
    SELECT * FROM city_prefix_match
    UNION
    SELECT * FROM trigram_match
) AS candidate
ORDER BY
    lower(city) = lower(%(search_string)s) DESC,
    starts_with(lower(long_friendly), lower(%(search_string)s)) DESC,
    lower(city) <-> %(search_string)s,
    lower(long_friendly) <-> %(search_string)s
LIMIT 10
"""

SQL_POINT = "ST_SetSRID(ST_MakePoint(%(lon)s, %(lat)s), 4326)::geography"

Q_REVERSE_GEOCODE = f"""
SELECT long_friendly FROM location ORDER BY coordinates <-> {SQL_POINT} LIMIT 1
"""

Q_INSERT_LOCATIONS = """
INSERT INTO location (
    short_friendly,
    long_friendly,
    city,
    country,
    country_code,
    subdivision_code,
    coordinates,
    verification_required
) VALUES (
    %(short_friendly)s,
    %(long_friendly)s,
    %(city)s,
    %(country)s,
    %(country_code)s,
    %(subdivision_code)s,
    ST_SetSRID(ST_MakePoint(%(lon)s, %(lat)s), 4326),
    %(verification_required)s
) ON CONFLICT DO NOTHING
"""

Q_LOCATIONS_WITHOUT_CODES = """
SELECT long_friendly FROM location WHERE country_code IS NULL
"""

Q_SET_LOCATION_CODES = """
UPDATE
    location
SET
    country_code = %(country_code)s,
    subdivision_code = %(subdivision_code)s
WHERE
    long_friendly = %(long_friendly)s
"""

_CODES_BATCH_SIZE = 1000

async def init_db() -> None:
    with open(_locations_json_file) as f:
        locations = json.load(f)

    async with api_tx() as tx:
        if (await tx.require_one("SELECT COUNT(*) FROM location"))['count'] == 0:
            await tx.executemany(Q_INSERT_LOCATIONS, locations)
            return

    async with api_tx('READ COMMITTED') as tx:
        rows = await (await tx.execute(Q_LOCATIONS_WITHOUT_CODES)).fetchall()

    by_long_friendly = {l['long_friendly']: l for l in locations}
    missing = [
        by_long_friendly[row['long_friendly']]
        for row in rows
        if row['long_friendly'] in by_long_friendly
    ]

    for i in range(0, len(missing), _CODES_BATCH_SIZE):
        async with api_tx('READ COMMITTED') as tx:
            await tx.executemany(
                Q_SET_LOCATION_CODES, missing[i:i + _CODES_BATCH_SIZE])

@AsyncLruCache(maxsize=26**3)
async def get_search_locations(q: str | None) -> object:
    if q is None:
        return []

    normalized_whitespace = ' '.join(q.split())

    if len(normalized_whitespace) < 1:
        return []

    params = dict(
        first_character=normalized_whitespace[0],
        search_string=normalized_whitespace,
    )

    async with api_tx('READ COMMITTED') as tx:
        row_tx = await tx.execute(Q_SEARCH_LOCATIONS, params)
        rows = await row_tx.fetchall()
        return [row['long_friendly'] for row in rows]

GRID_METRES = 5000
METRES_PER_DEGREE = 111_320

def snap_to_grid(lat: float, lon: float) -> dict[str, float]:
    step = GRID_METRES / METRES_PER_DEGREE
    snapped_lat = max(-90.0, min(90.0, round(lat / step) * step))
    lon_step = step / max(math.cos(math.radians(snapped_lat)), 1e-9)
    return dict(lat=snapped_lat, lon=round(lon / lon_step) * lon_step)

async def get_reverse_geocode(lat: float, lon: float) -> object:
    async with api_tx('READ COMMITTED') as tx:
        row = await tx.require_one(Q_REVERSE_GEOCODE, snap_to_grid(lat, lon))
        return dict(location=row['long_friendly'])
