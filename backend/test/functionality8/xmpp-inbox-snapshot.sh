#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

sleep 3 # The chat service takes some time to flush messages to the DB

q "delete from person"
q "delete from banned_person"
q "delete from banned_person_admin_token"
q "delete from duo_session"
q "delete from mam_message"
q "delete from inbox"
q "delete from intro_hash"

../util/create-user.sh user1 0 0
../util/create-user.sh user2 0 1

assume_role user1 ; user1token=$SESSION_TOKEN
assume_role user2 ; user2token=$SESSION_TOKEN

user1uuid=$(get_uuid 'user1@example.com')
user2uuid=$(get_uuid 'user2@example.com')

user1id=$(get_id 'user1@example.com')
user2id=$(get_id 'user2@example.com')

q "update photo set uuid = 'my-photo-uuid', blurhash = 'my-blurhash'"

# Like setup.sh's chat_auth, but on a named harness connection so that several
# users can be online at once.
chat_auth_as () {
  local connectionId=$1
  local fromUuid=$2
  local fromToken=$3

  local auth64=$(printf '\0%s\0%s' "$fromUuid" "$fromToken" | base64 -w 0)

  read -r -d '' authJson <<EOF || true
{
  "auth": {
    "@xmlns": "urn:ietf:params:xml:ns:xmpp-sasl",
    "@mechanism": "PLAIN",
    "#text": "${auth64}"
  }
}
EOF

  curl -X POST "http://localhost:3001/config?id=${connectionId}" \
    -H "Content-Type: application/json" \
    -d '{ "server": "ws://api:5000/chat" }'

  sleep 0.2

  curl -X POST "http://localhost:3001/send?id=${connectionId}" \
    -H "Content-Type: application/json" \
    -d "$authJson"

  sleep 1

  curl -sX GET "http://localhost:3001/pop?id=${connectionId}" > /dev/null
}

send_message_as () {
  local connectionId=$1
  local fromUuid=$2
  local toUuid=$3
  local message=$4

  curl -X POST "http://localhost:3001/send?id=${connectionId}" \
    -H "Content-Type: application/json" \
    -d "$(chat_message_json "$fromUuid" "$toUuid" "$message")"

  # Wait for the message store to flush and the inbox entry to be pushed
  sleep 2
}

query_inbox_snapshot () {
  local connectionId=$1

  curl -sX GET "http://localhost:3001/pop?id=${connectionId}" > /dev/null
  sleep 0.5

  curl -X POST "http://localhost:3001/send?id=${connectionId}" \
    -H "Content-Type: application/json" \
    -d '{ "duo_query_inbox": null }'

  sleep 1

  curl -sX GET "http://localhost:3001/pop?id=${connectionId}"
}

# Extracts the conversations from a popped `duo_inbox` stanza, redacting the
# unstable fields.
snapshot_conversations () {
  jq -sS -r '
    [.[] | .duo_inbox | select(. != null)][0]
    | .conversations
    | map(
        del(.url_slug)
        | .last_message_timestamp = "redacted"
        | .intro_score |= (. != null))
  '
}

chat_auth_as user1 "$user1uuid" "$user1token"
chat_auth_as user2 "$user2uuid" "$user2token"


echo "A message pushes a complete inbox entry to the recipient, before the message"

send_message_as user2 "$user2uuid" "$user1uuid" "intro from user 2"

received_1=$(curl -sX GET "http://localhost:3001/pop?id=user1")

actual_stanza_order=$(jq -s -r '[.[] | keys[0]] | join(",")' <<< "$received_1")
[[ "$actual_stanza_order" == "duo_inbox_entry,message" ]] \
  || { echo "Expected an inbox entry then a message, got '$actual_stanza_order'"; exit 1; }

actual_entry=$(jq -sS -r '
  [.[] | .duo_inbox_entry | select(. != null)][0]
  | del(.url_slug)
  | .last_message_timestamp = "redacted"
  | .intro_score |= (. != null)
' <<< "$received_1")

expected_entry=$(cat << EOF
{
  "image_blurhash": "my-blurhash",
  "image_uuid": "my-photo-uuid",
  "is_available": true,
  "is_verified": false,
  "last_message": "intro from user 2",
  "last_message_read": false,
  "last_message_timestamp": "redacted",
  "location": "intros",
  "hidden": false,
  "intro_score": true,
  "match_percentage": 50,
  "match_score": 0,
  "matches_search_filters": true,
  "name": "user2",
  "person_uuid": "${user2uuid}"
}
EOF
)

diff -u --color <(echo "$actual_entry") <(jq -S . <<< "$expected_entry")


echo "The inbox snapshot returns the same complete conversation"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color \
  <(echo "$actual_snapshot") \
  <(jq -S '[.]' <<< "$expected_entry")

actual_snapshot=$(query_inbox_snapshot user2 | snapshot_conversations)

diff -u --color \
  <(echo "$actual_snapshot") \
  <(jq -S . <<< '[]')


echo "An intro from a sender outside the viewer's search filters is flagged"

q "update search_preference set min_age = 90, max_age = 99 where person_id = ${user1id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color \
  <(echo "$actual_snapshot") \
  <(jq -S '[. | .matches_search_filters = false]' <<< "$expected_entry")

q "update search_preference set min_age = null, max_age = null where person_id = ${user1id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color <(echo "$actual_snapshot") <(jq -S '[.]' <<< "$expected_entry")


echo "An intro whose sender's own filters exclude a two-way viewer is flagged"

# The sender (user2) only wants to see 90-99 year olds, which excludes the
# ~26yo viewer (user1).
q "update search_preference set min_age = 90, max_age = 99 where person_id = ${user2id}"

# One-way (default): the sender's own age filter is ignored, so still matches.
actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)
diff -u --color <(echo "$actual_snapshot") <(jq -S '[.]' <<< "$expected_entry")

# Turn the viewer's age filter two-way.
assume_role user1
jc POST /search-filter -d '{ "two_way_filters": { "age": true } }'

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)
diff -u --color \
  <(echo "$actual_snapshot") \
  <(jq -S '[. | .matches_search_filters = false]' <<< "$expected_entry")

jc POST /search-filter -d '{ "two_way_filters": { "age": false } }'
q "update search_preference set min_age = null, max_age = null where person_id = ${user2id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)
diff -u --color <(echo "$actual_snapshot") <(jq -S '[.]' <<< "$expected_entry")


echo "An intro from a sender last online over a month ago is archived"

q "update person set last_online_time = now() - interval '2 months' where id = ${user2id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color \
  <(echo "$actual_snapshot") \
  <(jq -S '[. | .location = "archive"]' <<< "$expected_entry")

q "update person set last_online_time = now() where id = ${user2id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color <(echo "$actual_snapshot") <(jq -S '[.]' <<< "$expected_entry")


echo "A reply moves the conversation to chats on both sides"

send_message_as user1 "$user1uuid" "$user2uuid" "reply from user 1"

received_2=$(curl -sX GET "http://localhost:3001/pop?id=user2")

actual_entry=$(jq -sS -r '
  [.[] | .duo_inbox_entry | select(. != null)][0]
  | del(.url_slug)
  | .last_message_timestamp = "redacted"
  | .intro_score |= (. != null)
' <<< "$received_2")

expected_entry=$(cat << EOF
{
  "image_blurhash": null,
  "image_uuid": null,
  "is_available": true,
  "is_verified": false,
  "last_message": "reply from user 1",
  "last_message_read": false,
  "last_message_timestamp": "redacted",
  "location": "chats",
  "hidden": false,
  "intro_score": false,
  "match_percentage": 50,
  "match_score": 0,
  "matches_search_filters": true,
  "name": "user1",
  "person_uuid": "${user1uuid}"
}
EOF
)

diff -u --color <(echo "$actual_entry") <(jq -S . <<< "$expected_entry")

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

expected_snapshot=$(cat << EOF
[
  {
    "image_blurhash": "my-blurhash",
    "image_uuid": "my-photo-uuid",
    "is_available": true,
    "is_verified": false,
    "last_message": "reply from user 1",
    "last_message_read": true,
    "last_message_timestamp": "redacted",
    "location": "chats",
    "hidden": false,
    "intro_score": true,
    "match_percentage": 50,
    "match_score": 0,
    "matches_search_filters": true,
    "name": "user2",
    "person_uuid": "${user2uuid}"
  }
]
EOF
)

diff -u --color <(echo "$actual_snapshot") <(jq -S . <<< "$expected_snapshot")


echo "Being skipped hides the skipper's info and archives the conversation"

q "insert into skipped values (${user2id}, ${user1id}, false)"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

expected_snapshot=$(cat << EOF
[
  {
    "image_blurhash": null,
    "image_uuid": null,
    "is_available": false,
    "is_verified": false,
    "last_message": "reply from user 1",
    "last_message_read": true,
    "last_message_timestamp": "redacted",
    "location": "archive",
    "hidden": false,
    "intro_score": true,
    "match_percentage": null,
    "match_score": null,
    "matches_search_filters": true,
    "name": null,
    "person_uuid": "${user2uuid}"
  }
]
EOF
)

diff -u --color <(echo "$actual_snapshot") <(jq -S . <<< "$expected_snapshot")


echo "A shadow-banned partner is anonymised and archived, like a skipped one"

q "delete from skipped"
q "update person set shadow_banned_at = now(), shadow_banned_by = 'human' where id = ${user2id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color <(echo "$actual_snapshot") <(jq -S . <<< "$expected_snapshot")


echo "A chat with a partner last online over a month ago is archived, info intact"

q "update person set shadow_banned_at = null, shadow_banned_by = null where id = ${user2id}"
q "update person set last_online_time = now() - interval '2 months' where id = ${user2id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

expected_snapshot=$(cat << EOF
[
  {
    "image_blurhash": "my-blurhash",
    "image_uuid": "my-photo-uuid",
    "is_available": true,
    "is_verified": false,
    "last_message": "reply from user 1",
    "last_message_read": true,
    "last_message_timestamp": "redacted",
    "location": "archive",
    "hidden": false,
    "intro_score": true,
    "match_percentage": 50,
    "match_score": 0,
    "matches_search_filters": true,
    "name": "user2",
    "person_uuid": "${user2uuid}"
  }
]
EOF
)

diff -u --color <(echo "$actual_snapshot") <(jq -S . <<< "$expected_snapshot")

q "update person set last_online_time = now() where id = ${user2id}"

actual_snapshot=$(query_inbox_snapshot user1 | snapshot_conversations)

diff -u --color \
  <(echo "$actual_snapshot") \
  <(jq -S '[.[0] | .location = "chats"]' <<< "$expected_snapshot")


echo "The delivered stamp matches the inbox timestamp everywhere it appears"

curl -sX GET "http://localhost:3001/pop?id=user2" > /dev/null

send_message_as user2 "$user2uuid" "$user1uuid" "stamped message"

delivered_stamp=$(curl -sX GET "http://localhost:3001/pop?id=user2" \
  | jq -s -r '[.[] | .duo_message_delivered | select(. != null)][0]["@stamp"]')

entry_timestamp=$(curl -sX GET "http://localhost:3001/pop?id=user1" \
  | jq -s -r '[.[] | .duo_inbox_entry | select(. != null)][0].last_message_timestamp')

snapshot_timestamp=$(query_inbox_snapshot user1 \
  | jq -s -r '
      [.[] | .duo_inbox | select(. != null)][0]
      | .conversations[0].last_message_timestamp
    ')

[[ -n "$delivered_stamp" && "$delivered_stamp" != "null" ]] \
  || { echo "Missing delivered stamp"; exit 1; }
[[ "$entry_timestamp" == "$delivered_stamp" ]] \
  || { echo "Entry timestamp '$entry_timestamp' != stamp '$delivered_stamp'"; exit 1; }
[[ "$snapshot_timestamp" == "$delivered_stamp" ]] \
  || { echo "Snapshot timestamp '$snapshot_timestamp' != stamp '$delivered_stamp'"; exit 1; }


echo "The match score is the match that the viewer's search sorts by, to two decimals"

match_percentage_and_score () {
  query_inbox_snapshot user1 | snapshot_conversations \
    | jq -r '.[0] | "\(.match_percentage) \(.match_score)"'
}

q "
  update person set
    personality = array_full(47, 0.1)::vector,
    answer_vector = array_full(64, 0.1)::vector
  where id = ${user1id}"
q "
  update person set
    personality = array_full(47, 0.01)::vector,
    answer_vector = array_full(64, -0.01)::vector
  where id = ${user2id}"

[[ "$(match_percentage_and_score)" == "48 -0.06" ]]

q "update person set answer_vector_trial = false where id = ${user1id}"

[[ "$(match_percentage_and_score)" == "52 0.05" ]]

q "update person set answer_vector_trial = true where id = ${user1id}"

curl -sX GET "http://localhost:3001/pop?id=user1" > /dev/null

send_message_as user2 "$user2uuid" "$user1uuid" "scored message"

entry_score=$(curl -sX GET "http://localhost:3001/pop?id=user1" \
  | jq -s -r '[.[] | .duo_inbox_entry | select(. != null)][0].match_score')

[[ "$entry_score" == "-0.06" ]]

q "update person set answer_vector = array_full(64, 0)::vector where id = ${user2id}"

[[ "$(match_percentage_and_score)" == "50 0" ]]

q "update person set answer_vector = array_full(64, -0.0005)::vector where id = ${user2id}"

[[ "$(match_percentage_and_score)" == "50 0" ]]
