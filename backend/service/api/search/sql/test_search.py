import unittest

from pgvector import HalfVector, Vector

from serviceshared.database import Row, row_vector
from serviceshared.kvmatching.encoder import STORED_DIMS
from service.api.search.sql.search import (
    _HIDE_ME,
    _PROSPECT_DIDNT_SKIP_SEARCHER,
    _REPLY_RATE_AT_LEAST,
    _SEARCHER_DIDNT_MESSAGE_PROSPECT,
    _SEARCHER_DIDNT_SKIP_PROSPECT,
    _VERIFICATION_SATISFIED,
    build_uncached_search,
    search_only_filters,
)
from service.api.searchfilters import (
    SHOWS_ONLINE_STATUS,
    _TWO_WAY_ENUM_COLUMNS,
    ENUM_FILTERS,
    TWO_WAY_FILTER_KEYS,
    prospect_filters,
    two_way_filters,
)

SEARCH_ONLY = frozenset([
    'prospect.id != %(searcher_person_id)s',
    "'bot' <> ALL(prospect.roles)",
    'prospect.activated',
    'prospect.shadow_banned_at IS NULL',
    _HIDE_ME,
    _PROSPECT_DIDNT_SKIP_SEARCHER,
    _SEARCHER_DIDNT_SKIP_PROSPECT,
    _SEARCHER_DIDNT_MESSAGE_PROSPECT,
    _VERIFICATION_SATISFIED,
    _REPLY_RATE_AT_LEAST,
])

def maximal_prefs() -> Row:
    prefs: Row = {enum.param: [1] for enum in ENUM_FILTERS}
    prefs.update(
        distance_meters=1,
        same_country_only=True,
        searcher_country='United States',
        club_preference=None,
        sort_by='Match percentage',
        searcher_club_vector=Vector([0.0] * 64),
        searcher_club_names=['a club'],
        min_age=18,
        max_age=99,
        min_height_cm=1,
        max_height_cm=1,
        max_last_online_seconds=1,
        show_messaged=False,
        show_skipped=False,
        min_reply_percentage=50,
        has_answer_prefs=True,
        required_answer_question_ids=[1, 2],
        searcher_person_id=1,
        searcher_coordinates='POINT(0 0)',
        searcher_personality=Vector([0.0] * 47),
        searcher_answer_vector=Vector([0.0] * 64),
        searcher_answer_vector_trial=False,
        searcher_kv_vector=HalfVector([0.0] * STORED_DIMS),
        searcher_age=25,
        searcher_height_cm=170,
        searcher_count_answers=1,
    )
    for enum in ENUM_FILTERS:
        prefs[f'searcher_{enum.column}'] = [1] if enum.multi else 1
    for key in TWO_WAY_FILTER_KEYS:
        prefs[f'two_way_{key}'] = True
    return prefs


class TestMatchesSearchFiltersMirrorsSearch(unittest.TestCase):
    def test_search_applies_every_shared_filter(self) -> None:
        prefs = maximal_prefs()
        search_sql, _ = build_uncached_search(1, prefs, False)

        for clause in prospect_filters(prefs).clauses:
            self.assertIn(clause, search_sql)

    def test_search_applies_every_two_way_filter(self) -> None:
        prefs = maximal_prefs()
        search_sql, _ = build_uncached_search(1, prefs, False)

        reverse = two_way_filters(prefs)
        self.assertEqual(len(reverse.clauses), 1)
        [clause] = reverse.clauses
        self.assertIn(clause, search_sql)
        for key in TWO_WAY_FILTER_KEYS:
            column = _TWO_WAY_ENUM_COLUMNS.get(key)
            if column is None:
                continue
            self.assertIn(f'%(searcher_{column})s', clause)

    def test_search_only_predicates_are_declared(self) -> None:
        self.assertEqual(
            frozenset(search_only_filters(maximal_prefs()).clauses),
            SEARCH_ONLY,
        )

    def test_search_only_predicates_are_not_shared_ones(self) -> None:
        prefs = maximal_prefs()

        self.assertFalse(
            frozenset(search_only_filters(prefs).clauses)
            & frozenset(prospect_filters(prefs).clauses),
        )

    def test_club_ordering_changes_candidate_selection(self) -> None:
        match_prefs = maximal_prefs()
        clubs_prefs = maximal_prefs()
        clubs_prefs['sort_by'] = 'Similar clubs'

        match_sql, match_params = build_uncached_search(1, match_prefs, False)
        clubs_sql, clubs_params = build_uncached_search(1, clubs_prefs, False)

        self.assertNotIn('club_vector', match_sql)
        self.assertIn(
            'prospect.personality <#> %(sort_vector)s',
            match_sql,
        )

        self.assertIn(
            'prospect.club_vector <#> %(sort_vector)s',
            clubs_sql,
        )
        self.assertNotIn('-(prospect.club_vector', clubs_sql)
        self.assertEqual(
            row_vector(clubs_params, 'sort_vector').to_numpy().tolist(),
            [0.0] * 64,
        )

    def test_answer_vector_trial_orders_by_answer_vector(self) -> None:
        prefs = maximal_prefs()
        prefs['searcher_answer_vector_trial'] = True

        sql, params = build_uncached_search(1, prefs, False)

        self.assertIn('prospect.answer_vector <#> %(sort_vector)s', sql)
        self.assertNotIn('prospect.personality <#>', sql)
        self.assertEqual(params['sort_vector'], prefs['searcher_answer_vector'])

    def test_club_ordering_ranks_by_mutual_clubs_first(self) -> None:
        match_prefs = maximal_prefs()
        clubs_prefs = maximal_prefs()
        clubs_prefs['sort_by'] = 'Similar clubs'

        match = build_uncached_search(1, match_prefs, False)
        clubs = build_uncached_search(1, clubs_prefs, False)
        quiz = build_uncached_search(1, clubs_prefs, True)

        clubs_sql, clubs_params = clubs
        self.assertIn(
            'club_name = ANY(%(searcher_club_names)s::TEXT[])', clubs_sql)
        self.assertEqual(clubs_params['searcher_club_names'], ['a club'])

        for sql, params in (match, quiz):
            self.assertIn('0 AS mutual_club_count', sql)
            self.assertNotIn('searcher_club_names', sql)
            self.assertNotIn('searcher_club_names', params)

    def test_distance_ordering_ranks_by_geographic_proximity(self) -> None:
        prefs = maximal_prefs()
        prefs['sort_by'] = 'Distance'
        prefs['distance_meters'] = None

        sql, params = build_uncached_search(1, prefs, False)

        self.assertNotIn('%(sort_vector)s', sql)
        self.assertIn(
            'prospect.coordinates <-> %(searcher_coordinates)s::GEOGRAPHY'
            ' AS sort_distance',
            sql,
        )
        self.assertEqual(params['searcher_coordinates'], 'POINT(0 0)')

    def test_recency_ordering_ranks_newest_first(self) -> None:
        prefs = maximal_prefs()
        prefs['sort_by'] = 'Recently online'

        sql, params = build_uncached_search(1, prefs, False)

        self.assertNotIn('sort_vector', params)
        self.assertIn('prospect.last_online_time AS sort_distance', sql)
        self.assertEqual(sql.count('sort_distance DESC'), 2)
        self.assertNotIn('sort_distance ASC', sql)

    def test_only_recency_ordering_ranks_descending(self) -> None:
        for sort_by in ('Match percentage', 'Similar clubs', 'Distance'):
            prefs = maximal_prefs()
            prefs['sort_by'] = sort_by

            sql, _ = build_uncached_search(1, prefs, False)

            self.assertEqual(sql.count('sort_distance ASC'), 2)
            self.assertNotIn('sort_distance DESC', sql)

    def test_recency_ordering_hides_people_who_hide_online_status(self) -> None:
        prefs = maximal_prefs()
        prefs['max_last_online_seconds'] = None
        match_sql, _ = build_uncached_search(1, prefs, False)

        prefs['sort_by'] = 'Recently online'
        recency_sql, _ = build_uncached_search(1, prefs, False)
        quiz_sql, _ = build_uncached_search(1, prefs, True)

        self.assertIn(SHOWS_ONLINE_STATUS, recency_sql)
        self.assertNotIn(SHOWS_ONLINE_STATUS, match_sql)
        self.assertNotIn(SHOWS_ONLINE_STATUS, quiz_sql)

    def test_recency_ordering_applies_the_online_status_filter_once(self) -> None:
        prefs = maximal_prefs()
        prefs['sort_by'] = 'Recently online'

        sql, _ = build_uncached_search(1, prefs, False)

        self.assertEqual(sql.count(SHOWS_ONLINE_STATUS), 1)

    def test_recency_ordering_outranks_messages_received(self) -> None:
        prefs = maximal_prefs()
        prefs['searcher_count_answers'] = 0
        match_sql, _ = build_uncached_search(1, prefs, False)

        prefs['sort_by'] = 'Recently online'
        recency_sql, _ = build_uncached_search(1, prefs, False)

        self.assertIn('object_person_id = prospect_person_id', match_sql)
        self.assertNotIn('object_person_id = prospect_person_id', recency_sql)

    def test_ignoring_the_club_sort_selects_match_candidates(self) -> None:
        clubs_prefs = maximal_prefs()
        clubs_prefs['sort_by'] = 'Similar clubs'

        quiz_sql, quiz_params = build_uncached_search(1, clubs_prefs, True)

        self.assertNotIn('club_vector', quiz_sql)
        self.assertIn(
            'prospect.personality <#> %(sort_vector)s',
            quiz_sql,
        )


if __name__ == '__main__':
    unittest.main()
