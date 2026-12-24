#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -ex

q "delete from person"
q "delete from unmoderated_person"
q "delete from network_activity"
delete_emails

../util/create-user.sh user1 0 0
../util/create-user.sh user2 0 0
../util/create-user.sh user3 0 0
../util/create-user.sh user4 0 0
../util/create-user.sh user5 0 0
../util/create-user.sh reporterbot 0 0

q "update person set roles = '{\"bot\", \"mod\"}' where name = 'reporterbot'"

set_gold false "name in ('user1', 'user2', 'user3', 'user5')"

shadow_banned_by () {
  q "select coalesce(shadow_banned_by::text, 'nobody') from person where name = '$1'"
}

requires_age_verification () {
  q "select age_verification_required_at is not null from person where name = '$1'"
}

report_subjects () {
  get_emails | grep -F 'Report:' | grep -cF "$1" || true
}

assume_role user1
jc PATCH /profile-info -d '{ "about": "18. just looking for friends" }'

assume_role user2
jc PATCH /profile-info -d '{ "about": "17. just looking for friends" }'

_get_emails() {
  get_emails \
    | grep -vF 'Report:' \
    | grep -vF 'id:' \
    | grep -vF 'uuid:' \
    | grep -vF 'token:' \
    | grep -vF '/admin/ban-link/' \
    | grep -vF '/admin/shadow-ban-link/' \
    | grep -vF '/admin/mark-safe-link/'
}

# A report should only take a second to be sent, though we wait some extra time
# to test that the reporting system doesn't send duplicates
sleep 3

diff -u --color \
  <(_get_emails) \
  ../../test/fixtures/cron-emails-profilereporter

[[ "$(report_subjects '[profile reporter] [underage] [age verification required]')" == 1 ]]

[[ "$(shadow_banned_by user1)" == nobody ]]
[[ "$(shadow_banned_by user2)" == nobody ]]
[[ "$(requires_age_verification user1)" == f ]]
[[ "$(requires_age_verification user2)" == t ]]
[[ "$(q "select round(sum(shadow_bans)) from network_activity")" == 0 ]]
[[ "$(q "select count(*) from unmoderated_person")" == 0 ]]

[[ "$(q "select required_verification_level_id from person where name = 'user2'")" == 1 ]]

delete_emails

assume_role user3
jc PATCH /profile-info -d '{ "about": "looking for paypigs" }'

assume_role user4
jc PATCH /profile-info -d '{ "about": "looking for paypigs" }'

assert_eventually 2 report_subjects 'Report:'
[[ "$(report_subjects '[profile reporter] [asking for money]')" == 2 ]]
[[ "$(report_subjects '[profile reporter] [asking for money] [shadow banned]')" == 1 ]]
[[ "$(report_subjects '[underage]')" == 0 ]]
get_emails | grep -qxF 'Automatically lodged report: asking for money'

[[ "$(shadow_banned_by user3)" == model ]]
[[ "$(shadow_banned_by user4)" == nobody ]]
[[ "$(requires_age_verification user3)" == f ]]
[[ "$(q "select round(sum(shadow_bans)) from network_activity")" == 1 ]]

delete_emails

assume_role user5
jc PATCH /profile-info -d '{ "about": "looking for a sugar baby" }'

assert_eventually 1 report_subjects '[profile reporter] [offering money] [shadow banned]'
[[ "$(report_subjects '[underage]')" == 0 ]]
get_emails | grep -qxF 'Automatically lodged report: offering money'

[[ "$(shadow_banned_by user5)" == model ]]

delete_emails

echo 'A shadow-banned member is not reported again'

jc PATCH /profile-info -d '{ "about": "still looking for a sugar baby" }'

sleep 3

[[ "$(report_subjects 'Report:')" == 0 ]]
[[ "$(q "select count(*) from unmoderated_person")" == 1 ]]

echo 'The mark-safe link only silences the violation that was reported'

c GET "/admin/mark-safe/$(q "
  select token
  from banned_person_admin_token
  join person on person.id = person_id
  where name = 'user5' and source = 'profile reporter'")"

[[ "$(shadow_banned_by user5)" == nobody ]]
[[ "$(q "select source || ': ' || violation from marked_safe")" == \
  'profile reporter: offering money' ]]

assert_eventually 0 q "select count(*) from unmoderated_person"

[[ "$(report_subjects 'Report:')" == 0 ]]
[[ "$(shadow_banned_by user5)" == nobody ]]

jc PATCH /profile-info -d '{ "about": "17 and looking for a sugar baby" }'

assert_eventually 1 report_subjects '[profile reporter] [underage] [age verification required]'
[[ "$(report_subjects 'Report:')" == 1 ]]
get_emails | grep -qxF 'Automatically lodged report: underage'

[[ "$(shadow_banned_by user5)" == nobody ]]
[[ "$(requires_age_verification user5)" == t ]]
