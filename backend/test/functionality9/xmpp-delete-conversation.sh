#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

sleep 3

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
../util/create-user.sh user3 0 0

q "update person set sign_up_time = now() - interval '7 days'"

q "update person
   set intros_notification = 1, chats_notification = 1,
       intro_seconds = 0, chat_seconds = 0"

assume_role user2 ; user2token=$SESSION_TOKEN
assume_role user3 ; user3token=$SESSION_TOKEN
assume_role user1 ; user1token=$SESSION_TOKEN

user1uuid=$(get_uuid 'user1@example.com')
user2uuid=$(get_uuid 'user2@example.com')
user3uuid=$(get_uuid 'user3@example.com')

user1id=$(get_id 'user1@example.com')
user2id=$(get_id 'user2@example.com')
user3id=$(get_id 'user3@example.com')

inbox_messages () {
  query_inbox_snapshot "$1" | jq -rs '
    [.[] | .duo_inbox | select(. != null)][0].conversations
    | map("\(.location) \(.last_message_read) \(.last_message)")
    | join(",")' || echo "no answer"
}

conversation_messages () {
  get_conversation_as "$1" "$2" | jq -rs '
    if any(.[]; .iq.fin) then
      [.[] | .message.result.forwarded.message.body | select(. != null)]
      | join(",")
    else
      "no answer"
    end'
}

pushed_inbox_entry () {
  curl -sX GET "http://localhost:3001/pop?id=$1" \
    | jq -rs '[.[] | .duo_inbox_entry | select(. != null)][0].last_message'
}

chat_auth_as user1 "$user1uuid" "$user1token"
chat_auth_as user2 "$user2uuid" "$user2token"
chat_auth_as user3 "$user3uuid" "$user3token"

register_push_token_as user1 "user-1-token"

send_message_as user2 "$user2uuid" "$user1uuid" "intro from 2"
send_message_as user1 "$user1uuid" "$user2uuid" "reply from 1"
send_message_as user2 "$user2uuid" "$user1uuid" "rude from 2"

[[ "$(inbox_messages user1)" == "chats false rude from 2" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "intro from 2,reply from 1,rude from 2" ]]


echo "Deleting hides the conversation from the deleter only"

c POST "/delete-conversation/by-uuid/${user2uuid}"

[[ "$(inbox_messages user1)" == "" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "" ]]
[[ "$(q "select count(*) from inbox where person_uuid = '${user1uuid}' and unread_count > 0")" == 0 ]]

[[ "$(inbox_messages user2)" == "chats true rude from 2" ]]
[[ "$(conversation_messages user2 "$user1uuid")" == "intro from 2,reply from 1,rude from 2" ]]


echo "A reaction to a deleted message doesn't bring the conversation back"

mam_id=$(get_conversation_as user2 "$user1uuid" | mam_id_by_body "reply from 1")

clear_pushes

send_reaction_as user2 "$user1uuid" "$mam_id" "👍"
curl -sX GET "http://localhost:3001/pop?id=user2" | grep -q duo_reaction_delivered

[[ "$(count_pushes_to user-1-token)" == 0 ]]
[[ "$(inbox_messages user1)" == "" ]]
[[ "$(inbox_messages user2)" == "chats true Reacted 👍 to: reply from 1" ]]


echo "A new message starts a new conversation"

send_message_as user2 "$user2uuid" "$user1uuid" "new from 2"

[[ "$(pushed_inbox_entry user1)" == "new from 2" ]]
[[ "$(count_pushes_to user-1-token)" == 1 ]]
[[ "$(inbox_messages user1)" == "chats false new from 2" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "new from 2" ]]


echo "The deleter's own new message puts the conversation back in their inbox"

c POST "/delete-conversation/by-uuid/${user2uuid}"
[[ "$(inbox_messages user1)" == "" ]]

send_message_as user1 "$user1uuid" "$user2uuid" "new from 1"

[[ "$(pushed_inbox_entry user1)" == "new from 1" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "new from 1" ]]


echo "Deleting removes a last message that's newer than its inbox entry"

q "update inbox set timestamp = timestamp - 1 where person_uuid = '${user1uuid}'"
c POST "/delete-conversation/by-uuid/${user2uuid}"

[[ "$(inbox_messages user1)" == "" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "" ]]


echo "A conversation with no inbox entry can be deleted"

q "delete from inbox where person_uuid = '${user1uuid}'"
[[ "$(conversation_messages user1 "$user2uuid")" == *"new from 1" ]]

c POST "/delete-conversation/by-uuid/${user2uuid}"

[[ "$(inbox_messages user1)" == "" ]]
[[ "$(conversation_messages user1 "$user2uuid")" == "" ]]


echo "The sender of a deleted hidden intro starts over"

send_message_as user3 "$user3uuid" "$user1uuid" "ur tiddies look nice"
[[ "$(inbox_messages user1)" == "intros true ur tiddies look nice" ]]

c POST "/delete-conversation/by-uuid/${user3uuid}"
send_message_as user3 "$user3uuid" "$user1uuid" "how was your week"
[[ "$(inbox_messages user1)" == "intros false how was your week" ]]


echo "A conversation with no messages can be deleted, and its sender skipped"

q "delete from mam_message
   where person_id = ${user1id} and remote_bare_jid = '${user3uuid}'"
jc POST "/skip/by-uuid/${user3uuid}" -d '{ "delete_conversation": true }'

[[ "$(inbox_messages user1)" == "" ]]
[[ "$(q "select count(intro_score) from inbox
         where person_uuid = '${user1uuid}'")" == 0 ]]
[[ "$(q "select reported from skipped
         where subject_person_id = ${user1id}
         and object_person_id = ${user3id}")" == f ]]


echo "Nothing is saved or reported if the deletion fails"

delete_emails
send_message_as user2 "$user2uuid" "$user1uuid" "still here"
q "alter table inbox add constraint deletion_fails
   check (deleted_up_to is null) not valid"
! jc POST "/skip/by-uuid/${user2uuid}" \
  -d '{ "report_reason": "rude", "delete_conversation": true }'
q "alter table inbox drop constraint deletion_fails"

[[ "$(inbox_messages user1)" == "chats false still here" ]]
[[ "$(q "select count(*) from skipped
         where object_person_id = ${user2id}")" == 0 ]]
[[ "$(get_emails)" != *"still here"* ]]


echo "Moderators get the deleted messages when the deleter reports"

send_message_as user2 "$user2uuid" "$user1uuid" "back again"
jc POST "/skip/by-uuid/${user2uuid}" \
  -d '{ "report_reason": "rude", "delete_conversation": true }'
send_message_as user2 "$user2uuid" "$user1uuid" "blocked"

deleted_messages_in_report () {
  get_emails | grep -cE "rude from 2|back again" || true
}
assert_eventually 2 deleted_messages_in_report

[[ "$(inbox_messages user1)" == "" ]]


echo "Deleting a conversation that never existed does nothing"

c POST "/delete-conversation/by-uuid/00000000-0000-4000-8000-000000000000"

[[ "$(q "select count(*) from inbox
         where prospect_uuid = '00000000-0000-4000-8000-000000000000'")" == 0 ]]


echo "An ID that isn't a UUID is rejected"

! c POST "/delete-conversation/by-uuid/123" || exit 1
! c POST "/skip/by-uuid/123" || exit 1
! c POST "/unskip/by-uuid/123" || exit 1


echo "Deleting an account deletes its inbox but not the other person's"

q "insert into inbox (person_uuid, prospect_uuid, timestamp, unread_count, body, direction)
   values
     ('${user1uuid}', '${user2uuid}', 1, 0, '', 'I'),
     ('${user2uuid}', '${user1uuid}', 1, 0, '', 'O')
   on conflict do nothing"

[[ "$(q "select count(*) from inbox
         where person_uuid = '${user1uuid}'
         and prospect_uuid = '${user2uuid}'")" == 1 ]]

q "delete from person where uuid = '${user1uuid}'"

[[ "$(q "select count(*) from inbox where person_uuid = '${user1uuid}'")" == 0 ]]
[[ "$(q "select count(*) from inbox where prospect_uuid = '${user1uuid}'
         and person_uuid = '${user2uuid}'")" == 1 ]]
