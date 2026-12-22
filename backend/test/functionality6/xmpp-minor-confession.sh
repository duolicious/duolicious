#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from person"
q "delete from duo_session"
q "delete from mam_message"
q "delete from inbox"
q "delete from intro_hash"
delete_emails

../util/create-user.sh user1 0 0
../util/create-user.sh user2 0 0
../util/create-user.sh reporterbot 0 0

q "update person set roles = '{\"bot\"}' where name = 'reporterbot'"

assume_role user1 ; user1token=$SESSION_TOKEN
assume_role user2 ; user2token=$SESSION_TOKEN

user1uuid=$(get_uuid 'user1@example.com')
user2uuid=$(get_uuid 'user2@example.com')

count_reports () {
  get_emails | grep -c -F 'Report:' || true
}

requires_age_verification () {
  q "select age_verification_required_at is not null from person where name = 'user1'"
}

send_message "$user2uuid" "$user2token" "$user1uuid" 'how old are you?'
send_message "$user1uuid" "$user1token" "$user2uuid" 'im 15 lol, i lied about my age'

assert_eventually 1 count_reports

get_emails | grep -F 'Report:' | grep -F '[chat model] [underage] [age verification required]'
get_emails | grep -qxF 'Automatically lodged report: Child safety (chat)'
get_emails | grep -qxF -- '- other person: how old are you?'
get_emails | grep -qxF -- '- accused (flagged message): im 15 lol, i lied about my age'

echo 'The report describes the other person and links to ban them'

[[ "$(get_emails | grep -cxF 'role: Other person')" == 1 ]]
get_emails | grep -qF 'Ban ACCUSED (user1) for one month'
get_emails | grep -qF 'Ban OTHER PERSON (user2) for one month'
get_emails | grep -qF 'Shadow-ban OTHER PERSON (user2)'

[[ "$(q "select required_verification_level_id from person where name = 'user1'")" == 1 ]]
[[ "$(requires_age_verification)" == t ]]

echo 'A reported member cannot chat until they pass an age check'

sleep 4

send_message "$user1uuid" "$user1token" "$user2uuid" 'honestly im 15'

sleep 3

[[ "$(count_reports)" == 1 ]]
[[ "$(q "select count(*) from mam_message")" == 4 ]]

echo 'A member marked safe for this claim is not reported again'

c GET "/admin/mark-safe/$(q "
  select token
  from banned_person_admin_token
  join person on person.id = person_id
  where name = 'user1' and source = 'chat model'
  limit 1")"

[[ "$(q "select source || ': ' || violation from marked_safe")" == \
  'chat model: underage' ]]
[[ "$(requires_age_verification)" == f ]]

sleep 4

send_message "$user1uuid" "$user1token" "$user2uuid" 'honestly im 15'

assert_eventually 6 q "select count(*) from mam_message"

sleep 3

[[ "$(count_reports)" == 1 ]]
[[ "$(requires_age_verification)" == f ]]
