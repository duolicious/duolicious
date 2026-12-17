#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from duo_session"
q "delete from person"
q "delete from onboardee"
q "delete from person_club"
q "delete from club"

../util/create-user.sh searcher 0 0
../util/create-user.sh matchy 0 0
../util/create-user.sh clubby 0 0

assume_role searcher
jc POST /answer -d '{ "question_id": 1001, "answer": true, "public": false }'
jc POST /answer -d '{ "question_id": 1002, "answer": true, "public": false }'
jc POST /join-club -d '{ "name": "tiny club" }'
jc POST /join-club -d '{ "name": "tinier club" }'

assume_role matchy
jc POST /answer -d '{ "question_id": 1001, "answer": true, "public": false }'
jc POST /answer -d '{ "question_id": 1002, "answer": true, "public": false }'

assume_role clubby
jc POST /answer -d '{ "question_id": 1001, "answer": false, "public": false }'
jc POST /answer -d '{ "question_id": 1002, "answer": false, "public": false }'
jc POST /join-club -d '{ "name": "tiny club" }'
jc POST /join-club -d '{ "name": "tinier club" }'

# Clubs below the embedding member floor are excluded from the
# factorization, so pad both clubs past ten members with users who are
# hidden from search.
for i in $(seq 1 8)
do
  ../util/create-user.sh "filler$i" 0 0
  assume_role "filler$i"
  jc POST /join-club -d '{ "name": "tiny club" }'
  jc POST /join-club -d '{ "name": "tinier club" }'
done
q "update person set hide_me_from_strangers = true where name like 'filler%'"

embeddings_exist () {
  [[ "$(q "
    select count(*) from club
    where embedding != array_full(64, 0)::vector(64)
  ")" = 2 ]]
}

count=0
max_retries=60
while ! embeddings_exist; do
  ((count++)) || true

  if [[ $count -eq $max_retries ]]; then
    echo "Embeddings cron didn't run. Exiting."
    exit 1
  fi

  sleep 1
done

echo 'The refresh queue re-pools club vectors against the fresh embeddings'
nonzero_vectors () {
  q "
    select count(*) from person
    where club_vector != array_full(64, 0)::vector(64)
  "
}
assert_eventually "10" nonzero_vectors

search_names_in_order () {
  c GET "/search?n=10&o=0" | jq -r '[.[].name] | join(" ")'
}

search_names_sorted () {
  c GET "/search?n=10&o=0" | jq -r '[.[].name] | sort | join(" ")'
}

assume_role searcher

echo 'The default ordering is by match percentage'
response=$(c GET /search-filters | jq -r '.sort_by')
[[ "$response" = 'Match percentage' ]]
[[ "$(search_names_in_order)" = 'matchy clubby' ]]

echo 'Invalid sort_by values are rejected'
! jc POST /search-filter -d '{ "sort_by": "Dart throws" }' || exit 1

echo 'Ordering by Similar clubs puts club-sharers first'
jc POST /search-filter -d '{ "sort_by": "Similar clubs" }'
response=$(c GET /search-filters | jq -r '.sort_by')
[[ "$response" = 'Similar clubs' ]]
[[ "$(search_names_in_order)" = 'clubby matchy' ]]

echo 'Cached pages preserve the club ordering'
[[ "$(c GET '/search?n=1&o=0' | jq -r '.[0].name')" = 'clubby' ]]
[[ "$(c GET '/search?n=1&o=1' | jq -r '.[0].name')" = 'matchy' ]]

echo 'Playing Q&A ranks by match percentage despite the club ordering'
[[ "$(c GET '/search' | jq -r '[.[].name] | join(" ")')" = 'matchy' ]]
[[ "$(c GET '/search?n=2' | jq -r '[.[].name] | join(" ")')" = 'matchy clubby' ]]

echo 'The search tab rebuilds its own club-ranked pool afterwards'
[[ "$(search_names_in_order)" = 'clubby matchy' ]]

echo 'Leaving the shared clubs zeroes the searcher vector; order among tied prospects is unspecified'
jc POST /leave-club -d '{ "name": "tiny club" }'
jc POST /leave-club -d '{ "name": "tinier club" }'
[[ "$(search_names_sorted)" = 'clubby matchy' ]]

echo 'Sharing a club too small to have an embedding still ranks first'
assume_role matchy
jc POST /join-club -d '{ "name": "unembedded club" }'
assume_role searcher
jc POST /join-club -d '{ "name": "unembedded club" }'
[[ "$(search_names_in_order)" = 'matchy clubby' ]]
jc POST /leave-club -d '{ "name": "unembedded club" }'
assume_role matchy
jc POST /leave-club -d '{ "name": "unembedded club" }'

echo 'A searcher with no clubs still gets results in clubs mode'
assume_role matchy
jc POST /search-filter -d '{ "sort_by": "Similar clubs" }'
[[ "$(search_names_sorted)" = 'clubby searcher' ]]

echo 'Switching back to match percentage restores the default ordering'
assume_role searcher
jc POST /search-filter -d '{ "sort_by": "Match percentage" }'
[[ "$(search_names_in_order)" = 'matchy clubby' ]]

echo 'Ordering by Longer conversations serves everyone and caches its order'
jc POST /search-filter -d '{ "sort_by": "Longer conversations" }'
[[ "$(c GET /search-filters | jq -r '.sort_by')" = 'Longer conversations' ]]
[[ "$(search_names_sorted)" = 'clubby matchy' ]]
kv_order=$(search_names_in_order)
[[ "$(c GET '/search?n=1&o=0' | jq -r '.[0].name') $(c GET '/search?n=1&o=1' | jq -r '.[0].name')" = "$kv_order" ]]

echo 'Ordering by Recently online puts the most recently online prospect first'
q "update person set last_online_time = now() - interval '2 hours' where name = 'matchy'"
q "update person set last_online_time = now() - interval '1 hour' where name = 'clubby'"
jc POST /search-filter -d '{ "sort_by": "Recently online" }'
[[ "$(c GET /search-filters | jq -r '.sort_by')" = 'Recently online' ]]
[[ "$(search_names_in_order)" = 'clubby matchy' ]]

echo 'Cached pages preserve the recency ordering'
[[ "$(c GET '/search?n=1&o=0' | jq -r '.[0].name')" = 'clubby' ]]
[[ "$(c GET '/search?n=1&o=1' | jq -r '.[0].name')" = 'matchy' ]]

echo 'Coming online re-ranks the prospect'
q "update person set last_online_time = now() where name = 'matchy'"
[[ "$(search_names_in_order)" = 'matchy clubby' ]]

echo 'Playing Q&A ignores the recency ordering and its online status filter'
assume_role clubby
jc PATCH /profile-info -d '{ "show_my_online_status": "No" }'
assume_role searcher
[[ "$(c GET '/search?n=2' | jq -r '[.[].name] | join(" ")')" = 'matchy clubby' ]]

echo 'People who hide their online status are left out of the recency ordering'
[[ "$(search_names_in_order)" = 'matchy' ]]

echo 'People who hide their online status still appear in other orderings'
jc POST /search-filter -d '{ "sort_by": "Match percentage" }'
[[ "$(search_names_sorted)" = 'clubby matchy' ]]
assume_role clubby
jc PATCH /profile-info -d '{ "show_my_online_status": "Yes" }'

echo 'Ordering by Distance puts the nearest prospect first'
assume_role matchy
jc PATCH /profile-info -d '{ "location": "Los Angeles, California, United States" }'
assume_role clubby
jc PATCH /profile-info -d '{ "location": "Philadelphia, Pennsylvania, United States" }'

assume_role searcher
jc POST /search-filter -d '{ "furthest_distance": null }'
jc POST /search-filter -d '{ "sort_by": "Distance" }'
[[ "$(c GET /search-filters | jq -r '.sort_by')" = 'Distance' ]]
[[ "$(search_names_in_order)" = 'clubby matchy' ]]

echo 'Cached pages preserve the distance ordering'
[[ "$(c GET '/search?n=1&o=0' | jq -r '.[0].name')" = 'clubby' ]]
[[ "$(c GET '/search?n=1&o=1' | jq -r '.[0].name')" = 'matchy' ]]

echo 'Moving further away re-ranks the prospect'
assume_role clubby
jc PATCH /profile-info -d '{ "location": "Sydney, New South Wales, Australia" }'
assume_role searcher
[[ "$(search_names_in_order)" = 'matchy clubby' ]]

echo 'Moving the searcher re-ranks the prospects'
jc PATCH /profile-info -d '{ "location": "Sydney, New South Wales, Australia" }'
[[ "$(search_names_in_order)" = 'clubby matchy' ]]
