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
q "delete from messaged"
q "delete from intro_hash"

../util/create-user.sh user1 0 0
../util/create-user.sh user2 0 0

# Age the accounts so the intro spam heuristic treats them as trusted
q "update person set sign_up_time = now() - interval '7 days'"

# Everyone wants immediate notifications and has never been notified
q "update person
   set intros_notification = 1, chats_notification = 1,
       intro_seconds = 0, chat_seconds = 0"

assume_role user2 ; user2token=$SESSION_TOKEN
assume_role user1 ; user1token=$SESSION_TOKEN

user1uuid=$(get_uuid 'user1@example.com')
user2uuid=$(get_uuid 'user2@example.com')

user1id=$(get_id 'user1@example.com')
user2id=$(get_id 'user2@example.com')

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

send_as () {
  curl -sX GET "http://localhost:3001/pop?id=$1" > /dev/null
  curl -sX POST "http://localhost:3001/send?id=$1" \
    -H "Content-Type: application/json" \
    -d "$2" > /dev/null
  sleep 2
}

inbox_messages () {
  send_as "$1" '{ "duo_query_inbox": null }'

  curl -sX GET "http://localhost:3001/pop?id=$1" | jq -rs '
    [.[] | .duo_inbox | select(. != null)][0].conversations
    | map("\(.location) \(.last_message_read) \(.last_message)")
    | join(",")'
}

conversation () {
  send_as "$1" '{
    "iq": {
      "@type": "set",
      "@id": "q1",
      "query": {
        "@xmlns": "urn:xmpp:mam:2",
        "@queryid": "q1",
        "x": {
          "@xmlns": "jabber:x:data",
          "@type": "submit",
          "field": [
            { "@var": "FORM_TYPE", "value": "urn:xmpp:mam:2" },
            { "@var": "with", "value": "'"$2"'@duolicious.app" }
          ]
        },
        "set": {
          "@xmlns": "http://jabber/protocol/rsm",
          "max": "50",
          "before": ""
        }
      }
    }
  }'

  curl -sX GET "http://localhost:3001/pop?id=$1"
}

conversation_messages () {
  conversation "$1" "$2" | jq -rs '
    [.[] | .message.result.forwarded.message.body | select(. != null)]
    | join(",")'
}

pushed_inbox_entry () {
  curl -sX GET "http://localhost:3001/pop?id=$1" \
    | jq -rs '[.[] | .duo_inbox_entry | select(. != null)][0].last_message'
}

chat_auth_as user1 "$user1uuid" "$user1token"
chat_auth_as user2 "$user2uuid" "$user2token"

send_as user1 '{ "duo_register_push_token": { "@token": "user-1-token" } }'

send_as user2 "$(chat_message_json "$user2uuid" "$user1uuid" "intro from 2" id1)"
send_as user1 "$(chat_message_json "$user1uuid" "$user2uuid" "reply from 1" id2)"
send_as user2 "$(chat_message_json "$user2uuid" "$user1uuid" "rude from 2" id3)"

[[ "$(inbox_messages user1)" == "chats false rude from 2" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "intro from 2,reply from 1,rude from 2" ]]


echo "Deleting hides the conversation from the deleter only"

c POST "/delete-conversation/by-uuid/${user2uuid}"

[[ "$(inbox_messages user1)" == "" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "" ]]
[[ "$(q "select count(*) from inbox where luser = '${user1uuid}' and unread_count > 0")" == 0 ]]

[[ "$(inbox_messages user2)" == "chats true rude from 2" ]]
[[ "$(conversation_messages user2 "$user1uuid")" == "intro from 2,reply from 1,rude from 2" ]]


echo "A reaction to a deleted message doesn't bring the conversation back"

mam_id=$(
  conversation user2 "$user1uuid" | jq -rs '
    .[]
    | .message.result
    | select(.forwarded.message.body == "reply from 1")
    | .["@id"]')

clear_pushes

send_as user2 '{
  "duo_reaction": {
    "@to": "'"$user1uuid"'@duolicious.app",
    "@id": "r1",
    "@mam_id": "'"$mam_id"'",
    "@emoji": "👍"
  }
}'
curl -sX GET "http://localhost:3001/pop?id=user2" | grep -q duo_reaction_delivered

[[ "$(count_pushes_to user-1-token)" == 0 ]]
[[ "$(inbox_messages user1)" == "" ]]
[[ "$(inbox_messages user2)" == "chats true Reacted 👍 to: reply from 1" ]]


echo "A new message starts a new conversation"

send_as user2 "$(chat_message_json "$user2uuid" "$user1uuid" "new from 2" id4)"

[[ "$(pushed_inbox_entry user1)" == "new from 2" ]]
[[ "$(count_pushes_to user-1-token)" == 1 ]]
[[ "$(inbox_messages user1)" == "chats false new from 2" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "new from 2" ]]


echo "The deleter's own new message puts the conversation back in their inbox"

c POST "/delete-conversation/by-uuid/${user2uuid}"
[[ "$(inbox_messages user1)" == "" ]]

send_as user1 "$(chat_message_json "$user1uuid" "$user2uuid" "new from 1" id5)"

[[ "$(pushed_inbox_entry user1)" == "new from 1" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "new from 1" ]]


echo "Moderators get the deleted messages when the deleter reports"

delete_emails
c POST "/delete-conversation/by-uuid/${user2uuid}"
jc POST "/skip/by-uuid/${user2uuid}" -d '{ "report_reason": "rude" }'

report_mentions_deleted_message () { get_emails | grep -c "rude from 2"; }
assert_eventually 1 report_mentions_deleted_message

[[ "$(inbox_messages user1)" == "" ]]


echo "Deleting a conversation that doesn't exist is harmless"

c POST "/delete-conversation/by-uuid/00000000-0000-4000-8000-000000000000"
