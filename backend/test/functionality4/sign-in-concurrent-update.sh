#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

db_session () {
  PGPASSWORD="${DUO_DB_PASS:-password}" psql \
    -U "${DUO_DB_USER:-postgres}" \
    -d duo_api \
    -h "${DUO_DB_HOST:-localhost}" \
    -p "${DUO_DB_PORT:-5432}" \
    -v ON_ERROR_STOP=1 \
    > /dev/null
}

wait_until () {
  for _ in $(seq 1 100)
  do
    [[ "$(q "select exists ($1)")" == t ]] && return 0
    sleep 0.1
  done

  echo "wait_until timed out: $1" >&2
  return 1
}

sign_in_during () {
  local writes=$1
  shift

  exec {writer}> >(PGAPPNAME=concurrent-writer db_session)

  echo "begin; $writes" >&$writer

  wait_until "
    select 1 from pg_stat_activity
    where application_name = 'concurrent-writer'
    and state = 'idle in transaction'"

  local writer_pid=$(
    q "select pid from pg_stat_activity where application_name = 'concurrent-writer'")

  "$@" > /dev/null &
  local sign_in=$!

  wait_until "
    select 1 from pg_stat_activity
    where $writer_pid = any(pg_blocking_pids(pid))"

  echo 'commit;' >&$writer
  exec {writer}>&-

  wait "$sign_in"
}

q "delete from duo_session"
q "delete from social_identity"
q "delete from person"
q "delete from club"

../util/create-user.sh user1 0 0

person_id=$(q "select id from person where email = 'user1@example.com'")

echo 'Signing in succeeds when the chat service updates the last-online time mid-sign-in'

SESSION_TOKEN=$(
  jc POST /request-otp -d '{ "email": "user1@example.com" }' \
    | jq -r '.session_token')

sign_in_during "
  update person set last_online_time = now() where id = $person_id;" \
  jc POST /check-otp -d '{ "otp": "000000" }'

c POST /check-session-token > /dev/null

echo 'Signing in joins the pending club and saves signed-out answers when the club embeddings cron re-pools the person mid-sign-in'

qid=$(SESSION_TOKEN="" c GET '/public-next-questions?n=1&o=0' | jq -r '.[0].id')
count_answers=$(q "select count_answers from person where id = $person_id")

SESSION_TOKEN=$(
  jc POST /request-otp -d '{
    "email": "user1@example.com",
    "pending_club_name": "Knitting",
    "answers": [{ "question_id": '"$qid"', "answer": true, "public": true }]
  }' | jq -r '.session_token')

sign_in_during "
  update person
  set club_vector = array_full(64, 0)::vector(64)
  where id = $person_id;" \
  jc POST /check-otp -d '{ "otp": "000000" }'

[[ "$(q "select count(*) from person_club where person_id = $person_id and club_name = 'knitting'")" -eq 1 ]]
[[ "$(q "select answer from answer where person_id = $person_id and question_id = $qid")" == t ]]
[[ "$(q "select count_answers from person where id = $person_id")" -eq "$((count_answers + 1))" ]]
[[ "$(q "select count(*) from duo_session where answers is not null")" -eq 0 ]]

echo 'Signing in with Google joins the pending club when the club embeddings cron re-pools the person mid-sign-in'

SESSION_TOKEN=""
g_token=$(mint_google_token --sub google-sub-1 --email user1@example.com)

sign_in_during "
  update person
  set club_vector = array_full(64, 0)::vector(64)
  where id = $person_id;" \
  jc POST /sign-in-with-google \
    -d '{ "id_token": "'"$g_token"'", "pending_club_name": "Crochet" }'

[[ "$(q "select count(*) from person_club where person_id = $person_id and club_name = 'crochet'")" -eq 1 ]]
[[ "$(q "select count(*) from social_identity where provider = 'google' and person_id = $person_id")" -eq 1 ]]

echo 'Signing in with Apple succeeds when the chat service updates the last-online time mid-sign-in'

nonce="test-nonce-0000000000000000"
a_token=$(mint_apple_token --sub apple-sub-1 --email user1@example.com)

sign_in_during "
  update person set last_online_time = now() where id = $person_id;" \
  jc POST /sign-in-with-apple \
    -d '{ "identity_token": "'"$a_token"'", "nonce": "'"$nonce"'" }'

[[ "$(q "select count(*) from social_identity where provider = 'apple' and person_id = $person_id")" -eq 1 ]]
