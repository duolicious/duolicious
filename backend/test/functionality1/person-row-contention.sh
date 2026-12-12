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
  done

  wait "${pids[@]}"
done

kill "$writer1" "$writer2"

cat "$statuses"

[[ "$(wc -l < "$statuses")" == 180 ]]
[[ "$(grep -vc '^200 ' "$statuses")" == 0 ]]
[[ "$(q "select count_answers from person where id = $person_id")" == 80 ]]
