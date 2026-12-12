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

account_count () {
  q "select count(*) from person where uuid = '$USER_UUID'"
}

delete_account_during () {
  exec {writer}> >(PGAPPNAME=concurrent-writer db_session)

  echo "begin; $1" >&$writer

  wait_until "
    select 1 from pg_stat_activity
    where application_name = 'concurrent-writer'
    and state = 'idle in transaction'"

  local writer_pid=$(
    q "select pid from pg_stat_activity where application_name = 'concurrent-writer'")

  c DELETE /account &
  local deletion=$!

  wait_until "
    select 1 from pg_stat_activity
    where $writer_pid = any(pg_blocking_pids(pid))"

  echo 'commit;' >&$writer
  exec {writer}>&-

  wait "$deletion"
}

q "delete from duo_session"
q "delete from person"

echo 'Deleting an account succeeds when the chat disconnect updates its last-online time mid-deletion'

../util/create-user.sh user1 0 0
assume_role user1

delete_account_during "
  update person set last_online_time = now() where uuid = '$USER_UUID';
  update duo_session set last_online_time = now() where person_id = $PERSON_ID;"

[[ "$(account_count)" -eq 0 ]]

echo 'Deleting a PayPal subscriber succeeds when logging out clears its push token mid-deletion'

../util/create-user.sh user2 0 0
assume_role user2

curl -s -X POST 'http://localhost:3004/control/subscriptions/I-DELETE-OVERLAP' \
  -H 'Content-Type: application/json' \
  -d '{ "status": "ACTIVE", "custom_id": "'"$USER_UUID"'" }' > /dev/null

q "
  update gold_subscription
  set
    provider = 'paypal',
    provider_subscription_id = 'I-DELETE-OVERLAP',
    expires_at = 'infinity'
  where person_id = $PERSON_ID"

delete_account_during "
  update duo_session set push_token = null where person_id = $PERSON_ID;"

[[ "$(account_count)" -eq 0 ]]

[[ "$(
  curl -s -H 'Authorization: Bearer mock-access-token' \
    'http://localhost:3004/v1/billing/subscriptions/I-DELETE-OVERLAP' \
    | jq -r '.status'
)" == CANCELLED ]]
