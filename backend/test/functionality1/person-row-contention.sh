#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from duo_session"
q "delete from person"
q "delete from onboardee"

../util/create-user.sh user1 0 0

person_id=$(q "select id from person where email = 'user1@example.com'")

response=$(jc POST /request-otp -d '{ "email": "user1@example.com" }')
SESSION_TOKEN=$(echo "$response" | jq -r '.session_token')
jc POST /check-otp -d '{ "otp": "000000" }'

statuses=$(mktemp)

request () {
  curl \
    -s \
    -o /dev/null \
    -w "%{http_code} $1 $2\n" \
    -X "$1" \
    "http://localhost:5000$2" \
    --header "Authorization: Bearer $SESSION_TOKEN" \
    --header 'Content-Type: application/json' \
    -d "$3" \
    >> "$statuses"
}

write_person_row_until () {
  while [ "$SECONDS" -lt "$1" ]
  do
    q "
      update person set last_online_time = now()
      where id = $person_id
      returning pg_sleep(0.03)" > /dev/null
  done
}

writers_end=$((SECONDS + 600))
write_person_row_until "$writers_end" &
writer1=$!
write_person_row_until "$writers_end" &
writer2=$!
trap 'kill "$writer1" "$writer2" 2> /dev/null || true' EXIT

for round in 1 2 3 4
do
  pids=()

  for question_id in $(seq $((round * 20)) $((round * 20 + 19)))
  do
    request POST /answer \
      '{ "question_id": '"$question_id"', "answer": true, "public": true }' &
    pids+=($!)
  done

  for value in 150 160 170 180 190
  do
    request PATCH /profile-info '{ "height": '"$value"' }' &
    pids+=($!)
    request PATCH /profile-info '{ "occupation": "Job '"$value"'" }' &
    pids+=($!)
    request PATCH /profile-info '{ "about": "About '"$value $round"'" }' &
    pids+=($!)
    request POST /search-filter '{ "furthest_distance": '"$value"' }' &
    pids+=($!)
    request POST /search-filter-answer \
      '{ "question_id": '"$value"', "answer": true, "accept_unanswered": false }' &
    pids+=($!)
    request POST /join-club '{ "name": "club-'"$round-$value"'" }' &
    pids+=($!)
    request POST /request-otp '{ "email": "user1@example.com" }' &
    pids+=($!)
  done

  wait "${pids[@]}"
done

cat "$statuses"

[[ "$(wc -l < "$statuses")" == 220 ]]
[[ "$(grep -vc '^200 ' "$statuses")" == 0 ]]
[[ "$(q "select count_answers from person where id = $person_id")" == 80 ]]
[[ "$(q "select count(*) from person_club where person_id = $person_id")" == 20 ]]

q "
  insert into club (name)
  select 'quota-club-' || i from generate_series(1, 79) as i"
q "
  insert into person_club (person_id, club_name)
  select $person_id, 'quota-club-' || i from generate_series(1, 79) as i"

[[ "$(q "select count(*) from person_club where person_id = $person_id")" == 99 ]]

pids=()
for i in 1 2 3 4 5
do
  jc POST /join-club -d '{ "name": "over-quota-'"$i"'" }' > /dev/null &
  pids+=($!)
done
wait "${pids[@]}" || true

[[ "$(q "select count(*) from person_club where person_id = $person_id")" == 100 ]]
