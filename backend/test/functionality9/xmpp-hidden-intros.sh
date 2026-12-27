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

../util/create-user.sh sender 0 0
../util/create-user.sh polite 0 0
../util/create-user.sh rude 0 0
../util/create-user.sh crude 0 0
../util/create-user.sh recipient 0 0

q "update person set sign_up_time = now() - interval '7 days'"

q "update person
   set intros_notification = 1, chats_notification = 1,
       intro_seconds = 0, chat_seconds = 0"

assume_role sender ; sendertoken=$SESSION_TOKEN
assume_role polite ; politetoken=$SESSION_TOKEN
assume_role rude ; rudetoken=$SESSION_TOKEN
assume_role crude ; crudetoken=$SESSION_TOKEN
assume_role recipient ; recipienttoken=$SESSION_TOKEN

senderuuid=$(get_uuid 'sender@example.com')
politeuuid=$(get_uuid 'polite@example.com')
rudeuuid=$(get_uuid 'rude@example.com')
crudeuuid=$(get_uuid 'crude@example.com')
recipientuuid=$(get_uuid 'recipient@example.com')

# The recipient's view of its conversation with the given person, from the
# latest live inbox entry, as "location|hidden word, or hidden|last_message_read".
entry_fields () {
  local received=$1
  jq -sr '
    [.[] | .duo_inbox_entry | select(. != null)][-1]
    | "\(.location)|\(.hidden_word // .hidden)|\(.last_message_read)"
  ' <<< "$received"
}

message_checks_for () {
  q "select count(*) from notification_due
     where kind = 'intro'
     and person_id = (select id from person where uuid::text = '$1')"
}

snapshot_fields () {
  local connectionId=$1
  local personUuid=$2
  query_inbox_snapshot "$connectionId" | jq -sr '
    [.[] | .duo_inbox | select(. != null)][0]
    | .conversations[]
    | select(.person_uuid == "'"$personUuid"'")
    | "\(.location)|\(.hidden_word // .hidden)|\(.last_message_read)"
  '
}

chat_auth_as sender "$senderuuid" "$sendertoken"
chat_auth_as polite "$politeuuid" "$politetoken"
chat_auth_as rude "$rudeuuid" "$rudetoken"
chat_auth_as crude "$crudeuuid" "$crudetoken"
chat_auth_as recipient "$recipientuuid" "$recipienttoken"

register_push_token_as recipient 'recipient-token'

clear_pushes
curl -sX GET "http://localhost:3001/pop?id=recipient" > /dev/null



echo "A rude intro arrives hidden, already read, with no push"

send_message_as sender "$senderuuid" "$recipientuuid" "ur tiddies look nice"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|true|true" ]]
[[ "$(snapshot_fields recipient "$senderuuid")" == "intros|true|true" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 0 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 0 ]]



echo "A polite follow-up to a hidden intro stays hidden and silent"

send_message_as sender "$senderuuid" "$recipientuuid" "sorry, hope your week is going well"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|true|true" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 0 ]]
[[ "$(q "select unread_count from inbox
         where luser = '${recipientuuid}'
         and remote_bare_jid = '${senderuuid}@duolicious.app'")" -eq 0 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 0 ]]



echo "A polite intro isn't hidden"

send_message_as polite "$politeuuid" "$recipientuuid" "Your answer about road trips made me laugh"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|false|false" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 1 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 1 ]]



echo "Replying to a hidden intro turns it into an ordinary chat"

send_message_as recipient "$recipientuuid" "$senderuuid" "please be nicer"
send_message_as sender "$senderuuid" "$recipientuuid" "ok fair"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "chats|false|false" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 2 ]]



echo "Reacting to a hidden intro turns it into an ordinary chat"

send_message_as rude "$rudeuuid" "$recipientuuid" "ur tiddies are so hot"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|true|true" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 2 ]]

mam_id=$(get_conversation_as recipient "$rudeuuid" | mam_id_by_body "ur tiddies are so hot")
[[ -n "$mam_id" && "$mam_id" != "null" ]]

send_reaction_as recipient "$rudeuuid" "$mam_id" '👎'

[[ "$(snapshot_fields recipient "$rudeuuid")" == "chats|false|true" ]]

send_message_as rude "$rudeuuid" "$recipientuuid" "ok sorry"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "chats|false|false" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 3 ]]



echo "Turning the rude intro filter off brings rude intros back"

inbox_settings () {
  query_inbox_snapshot recipient | jq -c '.duo_inbox.settings | select(.)'
}

send_message_as crude "$crudeuuid" "$recipientuuid" "ur tiddies are perfect"

[[ "$(snapshot_fields recipient "$crudeuuid")" == "intros|true|true" ]]
[[ "$(inbox_settings)" == '{"hide_rude_intros":true,"hidden_words":[]}' ]]

assume_role recipient
jc PATCH /profile-info -d '{ "hide_rude_intros": "Never" }' && exit 1
jc PATCH /profile-info -d '{ "hide_rude_intros": "No" }'

[[ "$(snapshot_fields recipient "$crudeuuid")" == "intros|false|true" ]]
[[ "$(inbox_settings)" == '{"hide_rude_intros":false,"hidden_words":[]}' ]]



echo "With the filter off, a rude intro is unread and sends a push"

q "delete from notification_due"

send_message_as crude "$crudeuuid" "$recipientuuid" "ur tiddies are so big"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|false|false" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 4 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 1 ]]



echo "Turning the filter back on silences the same conversation again"

jc PATCH /profile-info -d '{ "hide_rude_intros": "Yes" }'
q "delete from notification_due"

send_message_as crude "$crudeuuid" "$recipientuuid" "guess you do not want to talk to me"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|true|true" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 4 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 0 ]]



echo "Hidden words are saved with the newest first, up to a limit"

too_long=$(printf 'a%.0s' {1..101})
too_long_normalized=$(printf 'ﷺ%.0s' {1..6})

jc PATCH /profile-info -d '{ "add_hidden_words": [] }' && exit 1
jc PATCH /profile-info -d '{ "add_hidden_words": [" "] }' && exit 1
jc PATCH /profile-info -d '{ "add_hidden_words": ["'"$too_long"'"] }' && exit 1
jc PATCH /profile-info -d '{ "add_hidden_words": ["'"$too_long_normalized"'"] }' && exit 1
jc PATCH /profile-info -d '{ "add_hidden_words": ["tele\u0000gram"] }' && exit 1

jc PATCH /profile-info -d "$(jq -nc '{ add_hidden_words: [range(199) | "word \(.)"] }')"
jc PATCH /profile-info -d '{ "add_hidden_words": ["telegram", "word 1"] }'
jc PATCH /profile-info -d '{ "add_hidden_words": ["snapchat", " telegram "] }'
jc PATCH /profile-info -d '{ "remove_hidden_word": "word 1" }'

[[ "$(q "select concat_ws(', ', cardinality(hidden_words), hidden_words[1],
                          hidden_words[2], hidden_words[3], hidden_words[199])
         from person where uuid = '${recipientuuid}'")" \
  == "199, snapchat, telegram, word 0, word 197" ]]



echo "An intro with a hidden word arrives hidden, with no push"

send_message_as polite "$politeuuid" "$recipientuuid" "Are you on Telegram? I like it there"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "intros|telegram|true" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 4 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 0 ]]



echo "Once the word is removed, the intro is back and unread"

jc PATCH /profile-info -d '{ "remove_hidden_word": "telegram" }'

[[ "$(snapshot_fields recipient "$politeuuid")" == "intros|false|false" ]]



echo "An intro without a hidden word sends a push"

send_message_as polite "$politeuuid" "$recipientuuid" "Or we can keep talking here instead"

[[ "$(count_pushes_to 'recipient-token')" -eq 5 ]]
[[ "$(message_checks_for "$recipientuuid")" -eq 1 ]]



echo "Hidden words don't hide or silence chats"

send_message_as recipient "$recipientuuid" "$politeuuid" "same here actually"
send_message_as polite "$politeuuid" "$recipientuuid" "so snapchat is out then"

received=$(curl -sX GET "http://localhost:3001/pop?id=recipient")
[[ "$(entry_fields "$received")" == "chats|false|false" ]]
[[ "$(count_pushes_to 'recipient-token')" -eq 6 ]]
