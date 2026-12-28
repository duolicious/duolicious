#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

write_input_file enable-mocking 1
sleep 1 # Wait for the TTL caches of the test/input files to expire

set -xe

# $1/$2 disable the IP-keyed/account-keyed rate limits ('1' to disable).
disable_rate_limits () {
  write_input_file disable-ip-rate-limit "$1"
  write_input_file disable-account-rate-limit "$2"
}

mock_ip () {
  write_input_file mock-ip-address "$1"
}

request_otp () {
  jc POST /request-otp -d '{ "email": "'"$1"'" }'
}

otp_limit_by_ip () {
  echo One IP address gets a limited number of OTPs
  disable_rate_limits 0 0
  mock_ip 256.256.0.0

    request_otp user1@example.com
    request_otp user1@example.com
    request_otp user1@example.com
  ! request_otp user2@example.com || exit 1
}

otp_limit_by_email () {
  echo The email-keyed OTP limit applies even when the IP address changes
  disable_rate_limits 1 0

  for x in {1..3}
  do
    mock_ip "256.256.3.${x}"
    request_otp user6@example.com
  done
  mock_ip 256.256.3.99
  ! request_otp user6@example.com || exit 1

  echo "The email-keyed limit doesn't affect other email addresses"
  request_otp user7@example.com
}

otp_limit_by_normalized_email () {
  echo Email aliases share one OTP allowance
  disable_rate_limits 1 0

  mock_ip 256.256.4.1
  request_otp otpvictim@gmail.com
  mock_ip 256.256.4.2
  request_otp otp.victim+a@gmail.com
  mock_ip 256.256.4.3
  request_otp OtpVictim+b@gmail.com
  mock_ip 256.256.4.4
  ! request_otp otpvictim@gmail.com || exit 1
}

otp_limit_shared_with_resend () {
  echo /resend-otp draws from the same per-email allowance
  disable_rate_limits 1 0

  mock_ip 256.256.5.1
  response=$(request_otp user8@example.com)
  SESSION_TOKEN=$(echo "$response" | jq -r '.session_token')
  mock_ip 256.256.5.2
  jc POST /resend-otp
  mock_ip 256.256.5.3
  jc POST /resend-otp
  mock_ip 256.256.5.4
  ! jc POST /resend-otp || exit 1
  SESSION_TOKEN=""
}

create_users () {
  disable_rate_limits 1 1
  q 'delete from person'
  ../util/create-user.sh user1 0 0
  ../util/create-user.sh user2 0 0
  ../util/create-user.sh user3 0 0
  ../util/create-user.sh user4 0 0
  ../util/create-user.sh user5 0 0
}

report_limit () {
  disable_rate_limits 1 1
  mock_ip 256.256.2.1
  assume_role user1
  user2uuid=$(get_uuid 'user2@example.com')
  disable_rate_limits 0 1

  echo Only the global rate limit should apply for regular skips
  c POST "/skip/by-uuid/${user2uuid}"
  c POST "/unskip/by-uuid/${user2uuid}"
  c POST "/skip/by-uuid/${user2uuid}"

  echo The stricter rate limit should apply for reports
    jc POST "/skip/by-uuid/${user2uuid}" -d '{ "report_reason": "smells bad" }'
     c POST "/unskip/by-uuid/${user2uuid}"
  ! jc POST "/skip/by-uuid/${user2uuid}" -d '{ "report_reason": "bad hair" }' || exit 1
}

search_limit_uncached () {
  echo Uncached search should be heavily rate-limited
  disable_rate_limits 1 1
  mock_ip 256.256.2.2
  assume_role user1
  disable_rate_limits 0 1

  for x in {1..15}
  do
    c GET '/search?n=1&o=0'
    sleep 0.1 # Avoid hitting the global rate limit
  done
  ! c GET '/search?n=1&o=0' || exit 1
}

search_limit_quiz_refresh () {
  echo "Q&A searches that rebuild the cache should be heavily rate-limited"
  disable_rate_limits 1 1
  mock_ip 256.256.2.5
  assume_role user1
  disable_rate_limits 0 1

  for x in {1..15}
  do
    c GET '/search?n=1'
    sleep 0.1 # Avoid hitting the global rate limit
  done
  ! c GET '/search?n=1' || exit 1

  echo "Q&A searches that read the cache should not be"
  c GET '/search'
  c GET '/search'
  c GET '/search'
}

search_limit_cached () {
  echo "Cached search shouldn't be heavily rate-limited"
  disable_rate_limits 1 1
  mock_ip 256.256.2.3
  assume_role user1
  disable_rate_limits 0 1

  c GET '/search?n=1&o=1'
  c GET '/search?n=1&o=1'
  c GET '/search?n=1&o=1'
}

search_limit_per_club () {
  echo "Rate limit should apply independently to clubs"
  disable_rate_limits 1 1
  mock_ip 256.256.2.4
  assume_role user1
  disable_rate_limits 0 1

  jc POST /join-club -d '{ "name": "Anime" }'
  jc POST /join-club -d '{ "name": "Manga" }'
  for x in {1..15}
  do
    c GET '/search?n=1&o=0&club=Anime'
    sleep 0.1 # Avoid hitting the global rate limit
  done
  ! c GET '/search?n=1&o=0&club=Anime' || exit 1
    c GET '/search?n=1&o=0&club=Manga'
}

search_limit_by_account () {
  echo Account-based rate limit should apply to search even if the IP address changes
  disable_rate_limits 1 1
  assume_role user3
  disable_rate_limits 0 0

  for x in {1..15}
  do
    mock_ip "256.256.1.${x}"
    c GET '/search?n=1&o=0'
    sleep 0.1 # Avoid hitting the global rate limit
  done
  ! c GET '/search?n=1&o=0' || exit 1

  echo "The IP-based rate limit doesn't apply to other accounts"
  assume_role user4
  c GET '/search?n=1&o=0'
}

verify_limit_by_account () {
  echo Account-based rate limit applies to /verify endpoint when IP changes
  disable_rate_limits 1 1
  assume_role user1
  disable_rate_limits 1 0
  true > ../../test/input/verification-mock-response-file

  for x in {1..8}
  do
    mock_ip "256.256.256.${x}"
    c POST /verify
    sleep 0.1 # Avoid hitting the global rate limit
  done
  ! c POST /verify || exit 1

  echo "The rate limit doesn't apply to other accounts"
  assume_role user5
  c POST /verify
}

open_chats () {
  disable_rate_limits 1 1
  assume_role user1 ; user1token=$SESSION_TOKEN
  assume_role user2 ; user2token=$SESSION_TOKEN
  user1uuid=$(get_uuid 'user1@example.com')
  user2uuid=$(get_uuid 'user2@example.com')
  chat_auth_as phone "$user1uuid" "$user1token"
  chat_auth_as laptop "$user1uuid" "$user1token"
  chat_auth_as other "$user2uuid" "$user2token"
}

chat_replies () {
  local connection=$1 times=$2 request=$3 reply=$4 expected=$5

  curl -sX POST "http://localhost:3001/send?id=$connection&x=[1-$times]" \
    -H "Content-Type: application/json" \
    -d "$request" > /dev/null

  sleep 1

  [[ "$(
    curl -sX GET "http://localhost:3001/pop?id=$connection" |
      jq -s "[.[] | select(.$reply)] | length"
  )" -eq "$expected" ]]
}

chat_limit_by_account () {
  echo An account has the same limits on all of its connections together
  disable_rate_limits 1 0

  chat_replies phone 35 '{ "duo_query_inbox": null }' duo_inbox 30
  chat_replies laptop 1 '{ "duo_query_inbox": null }' duo_inbox 0

  chat_replies phone 40 '{ "duo_ping": null }' duo_pong 40
  chat_replies laptop 40 '{ "duo_ping": null }' duo_pong 20

  echo "The limit doesn't apply to other accounts"
  chat_replies other 1 '{ "duo_query_inbox": null }' duo_inbox 1
}

inbox_limit_by_ip () {
  echo Accounts which share an IP address share its inboxes
  disable_rate_limits 0 1
  mock_ip 256.256.6.1

  chat_replies phone 20 '{ "duo_query_inbox": null }' duo_inbox 20
  chat_replies other 20 '{ "duo_query_inbox": null }' duo_inbox 10

  echo "The limit doesn't apply to other IP addresses"
  mock_ip 256.256.6.2
  chat_replies other 1 '{ "duo_query_inbox": null }' duo_inbox 1
}

follow_repeatedly () {
  jq -nc --arg uuid "$user2uuid" --argjson times "$1" \
    '{ duo_subscribe_online: { uuids: [range($times) | $uuid] } }'
}

chat_limit_by_ip () {
  echo An IP address gets a limited number of each kind of chat request
  disable_rate_limits 0 1
  mock_ip 256.256.6.3

  chat_replies phone 65 '{ "duo_query_visitors": null }' duo_visitors 60
  chat_replies phone 1 '{ "duo_query_inbox": null }' duo_inbox 1

  echo Following online statuses has a higher limit
  chat_replies phone 65 "$(follow_repeatedly 1)" duo_subscribe_successful 65

  echo Each online status in a batch counts
  chat_replies phone 1 "$(follow_repeatedly 35)" duo_subscribe_successful 35
  for _ in {1..4}; do
    chat_replies phone 1 "$(follow_repeatedly 475)" duo_subscribe_successful 475
  done
  chat_replies phone 1 "$(follow_repeatedly 1)" duo_subscribe_successful 0

  chat_replies phone 65 '{ "duo_ping": null }' duo_pong 60

  echo A connection is dropped if it carries on regardless
  chat_replies phone 100 '{ "duo_ping": null }' duo_pong 0
  chat_replies phone 1 '{ "duo_query_inbox": null }' duo_inbox 0
}

chat_sign_in_limit_by_ip () {
  echo An IP address that runs out of chat sign-ins is disconnected
  disable_rate_limits 1 1
  chat_auth_as guest "$user1uuid" wrong-token
  disable_rate_limits 0 1
  mock_ip 256.256.6.4

  local sign_in='{ "auth": { "@xmlns": "urn:ietf:params:xml:ns:xmpp-sasl" } }'
  chat_replies guest 65 "$sign_in" failure 60
  chat_replies guest 1 '{ "duo_ping": null }' duo_pong 0
}

otp_limit_by_ip
otp_limit_by_email
otp_limit_by_normalized_email
otp_limit_shared_with_resend
create_users
report_limit
search_limit_uncached
search_limit_quiz_refresh
search_limit_cached
search_limit_per_club
search_limit_by_account
verify_limit_by_account
open_chats
chat_limit_by_account
inbox_limit_by_ip
chat_limit_by_ip
chat_sign_in_limit_by_ip
