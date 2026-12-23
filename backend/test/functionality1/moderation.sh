#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

img1=$(rand_image)
img2=$(rand_image)

setup () {
  local num_photos=${1:-0}
  local make_bystander=${2:-false}

  q "delete from duo_session"
  q "delete from person"
  q "delete from onboardee"
  q "delete from banned_person"
  q "delete from banned_person_admin_token"
  q "delete from deleted_photo_admin_token"
  q "delete from banned_photo_hash"
  q "delete from network_activity"

  ../util/create-user.sh 'reporter@gmail.com' 0 0
  assume_role 'reporter@gmail.com'
  add_photos "${num_photos}"

  ../util/create-user.sh 'accuse.d+1@gmail.com' 0 0
  assume_role 'accuse.d+1@gmail.com'
  add_photos "${num_photos}"

  if [[ "${make_bystander}" == true ]]
  then
    ../util/create-user.sh 'bystander@gmail.com' 0 "${num_photos}"
  fi

  accused_id=$(
    q "select id from person where email = 'accuse.d+1@gmail.com'")

  accused_uuid=$(
    q "select uuid from person where email = 'accuse.d+1@gmail.com'")

  bystander_uuid=$(
    q "select uuid from person where email = 'bystander@gmail.com'")
}

tear_down () {
  q "delete from banned_person"
  q "delete from banned_person_admin_token"
  q "delete from deleted_photo_admin_token"
}

ban_token () {
  q "select token from banned_person_admin_token where person_id = ${accused_id} limit 1"
}

deleted_photo_token () {
  q "
  select token
  from deleted_photo_admin_token
  join photo
  on photo.uuid = deleted_photo_admin_token.photo_uuid
  where person_id = ${accused_id}
  "
}

set -xe

# A banned email can't get an OTP
no_otp_when_email_banned () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/ban/$(ban_token)"

  q "update banned_person set ip_address = '255.255.255.255'"

  ! ../util/create-user.sh 'accused@gmail.com' 0 0
}

# A banned ip can't get an OTP
no_otp_when_ip_banned () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/ban/$(ban_token)"

  q "update banned_person set normalized_email = 'nobody@example.com'"

  ! ../util/create-user.sh 'accused@gmail.com' 0 0
}

# A banned ip doesn't stop existing accounts signing in
sign_in_when_ip_banned () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/ban/$(ban_token)"

  q "update banned_person set normalized_email = 'nobody@example.com'"

  SESSION_TOKEN=""
  assume_role 'reporter@gmail.com'
  c POST /check-session-token
}

# Banning one user doesn't ban everyone
otp_when_others_are_banned () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/ban/$(ban_token)"

  q "update banned_person set ip_address = '255.255.255.255'"
  q "update banned_person set normalized_email = 'nobody@example.com'"

  ../util/create-user.sh 'bystander@gmail.com' 0 0
}

# Ban expiry is respected
ban_expiry () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/ban/$(ban_token)"

  q "update banned_person set expires_at = NOW() + interval '1 day'"
  ! ../util/create-user.sh 'accused@gmail.com' 0 0 || exit 1

  q "update banned_person set expires_at = NOW() - interval '1 day'"
  ../util/create-user.sh 'accused@gmail.com' 0 0
}

# token expiry is respected for bans
ban_token_expiry () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  q "update banned_person_admin_token set expires_at = NOW() - interval '1 day'"
  ! c GET "/admin/ban/$(ban_token)"
}

# token expiry is respected for photos
photo_token_expiry () {
  setup

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  q "update deleted_photo_admin_token set expires_at = NOW() - interval '1 day'"
  ! c GET "/admin/delete-photo/$(deleted_photo_token)"
}

report_mentions () {
  [[ "$(get_emails | grep -c -F "$1")" -gt 0 ]] && echo yes || echo no
}

# Only the person who should have been banned is deleted
specific_person_is_banned () {
  setup 0 true

  assume_role 'reporter@gmail.com'

  q "
    insert into duo_session (
      session_token_hash, person_id, email, ip_address, signed_in_at,
      session_expiry)
    values
      ('never-signed-in', ${accused_id}, 'accuse.d+1@gmail.com',
        '203.0.113.7', null, now() + interval '1 day'),
      ('expired', ${accused_id}, 'accuse.d+1@gmail.com',
        '203.0.113.8', now() - interval '7 months', now() - interval '1 day'),
      ('signed-out', ${accused_id}, 'accuse.d+1@gmail.com',
        '203.0.113.9', now(), now() + interval '1 day')"

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "my target" }'
  jc POST "/skip/by-uuid/${bystander_uuid}" -d '{ "report_reason": "collateral damage" }'

  assert_eventually yes report_mentions '203.0.113.9'
  [[ "$(report_mentions '203.0.113.7')" == no ]]
  [[ "$(report_mentions '203.0.113.8')" == no ]]

  [[ "$(q "select count(*) from person")" -eq 3 ]]

  c GET "/admin/ban/$(ban_token)"

  [[ "$(q "select count(*) from person")" -eq 2 ]]

  [[ "$(q "select count(*) from person where id = ${accused_id}")" -eq 0 ]]

  [[ "$(q "select distinct report_reasons \
    from banned_person \
    where normalized_email = 'accused@gmail.com'")" == '{"my target"}' ]]

  [[ "$(q "select ip_address \
    from banned_person \
    where ip_address << '203.0.113.0/24'")" == '203.0.113.9' ]]
}

# Only the photo which should have been deleted is delete
specific_photo_is_banned () {
  setup 1 true

  assume_role 'accuse.d+1@gmail.com'

  jc PATCH /profile-info \
    -d "{
            \"base64_file\": {
                \"position\": 1,
                \"base64\": \"${img1}\",
                \"top\": 0,
                \"left\": 0
            }
        }"

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  [[ "$(q "select count(*) from photo")" -eq 3 ]]
  [[ "$(q "select count(*) from banned_photo_hash")" -eq 0 ]]
  # The reporter, the accused and the bystander all have added-photo events
  [[ "$(q "select count(*) from person where last_event_name = 'added-photo'")" -eq 3 ]]

  local deleted_uuid=$(q "select uuid from photo where person_id = ${accused_id}")
  local deleted_hash=$(q "select hash from photo where person_id = ${accused_id}")
  wait_for_creation_by_uuid "${deleted_uuid}" 450
  wait_for_nsfw_scores

  c GET "/admin/delete-photo/$(deleted_photo_token)"

  [[ "$(q "select count(*) from photo")" -eq 2 ]]
  # The deleted photo's embedding is kept
  [[ "$(q "
    select vector_dims(embedding)
    from banned_photo_hash
    where hash = '${deleted_hash}'")" -eq 768 ]]
  wait_for_deletion_by_uuid "${deleted_uuid}"
  [[ "$(q "select count(*) from banned_photo_hash where hash <> ''")" -eq 1 ]]
  # Deleting the accused's photo reverts their added-photo event
  [[ "$(q "select count(*) from person where last_event_name = 'added-photo'")" -eq 2 ]]

  assume_role 'accuse.d+1@gmail.com'

  ! jc PATCH /profile-info \
    -d "{
            \"base64_file\": {
                \"position\": 2,
                \"base64\": \"${img1}\",
                \"top\": 0,
                \"left\": 0
            }
        }" || exit 1

  jc PATCH /profile-info \
    -d "{
            \"base64_file\": {
                \"position\": 3,
                \"base64\": \"${img2}\",
                \"top\": 0,
                \"left\": 0
            }
        }"

  [[ "$(q "select count(*) from photo")" -eq 3 ]]
}

bans_work_despite_no_active_sessions () {
  setup 0 true

  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "my target" }'
  jc POST "/skip/by-uuid/${bystander_uuid}" -d '{ "report_reason": "collateral damage" }'

  q "delete from duo_session"

  [[ "$(q "select count(*) from person")" -eq 3 ]]

  c GET "/admin/ban/$(ban_token)"

  [[ "$(q "select count(*) from person")" -eq 2 ]]

  [[ "$(q "select count(*) from person where id = ${accused_id}")" -eq 0 ]]

  [[ "$(q "select report_reasons \
    from banned_person \
    where normalized_email = 'accused@gmail.com'")" == '{"my target"}' ]]
}

# Make the existing reporter plus a second reporter fully trustworthy: 30+ days
# old, not shadow banned, verified, a 10+ character bio, 10+ answered questions
# and 5+ people messaged. Their reports then count toward the automod. The
# accused is given has_gold = false so the automod can apply to them (every user
# created by create-user.sh starts with has_gold = true).
setup_trustworthy_reporters () {
  setup

  ../util/create-user.sh 'reporter2@gmail.com' 0 0

  # Five distinct people for the reporters to have messaged
  local i
  for i in 1 2 3 4 5
  do
    ../util/create-user.sh "filler${i}@gmail.com" 0 0
  done

  q "insert into messaged (subject_person_id, object_person_id)
     select reporter.id, filler.id
     from person as reporter
     cross join person as filler
     where reporter.email in ('reporter@gmail.com', 'reporter2@gmail.com')
       and filler.email like 'filler%@gmail.com'
     on conflict do nothing"

  q "update person
     set sign_up_time = now() - interval '31 days',
         about = 'A genuine human bio',
         count_answers = 10,
         verification_level_id = 2
     where email in ('reporter@gmail.com', 'reporter2@gmail.com')"

  set_gold false "id = ${accused_id}"
}

accused_is_shadow_banned () {
  q "select shadow_banned_at is not null from person where id = ${accused_id}"
}

network_shadow_bans () {
  q "select round(sum(shadow_bans)) from network_activity"
}

# Two trustworthy bot reports automatically shadow ban a non-gold user
automod_shadow_bans_after_two_bot_reports () {
  setup_trustworthy_reporters

  # One bot report isn't enough
  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "this is a scammer" }'
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(network_shadow_bans)" == 0 ]]

  # A second one from another trustworthy reporter trips the automod
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "obviously a bot" }'
  [[ "$(accused_is_shadow_banned)" == t ]]
  [[ "$(network_shadow_bans)" == 1 ]]
  [[ "$(q "select shadow_banned_by from person where id = ${accused_id}")" == human ]]

  local banned_at
  banned_at=$(q "select shadow_banned_at from person where id = ${accused_id}")

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "still a bot" }'
  [[ "$(q "select shadow_banned_at from person where id = ${accused_id}")" == "$banned_at" ]]
  [[ "$(network_shadow_bans)" == 1 ]]
}

shadow_ban_link_shadow_bans_the_accused () {
  setup

  set_gold false "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/shadow-ban-link/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(network_shadow_bans)" == 0 ]]

  c GET "/admin/shadow-ban/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == t ]]
  [[ "$(q "select shadow_banned_by from person where id = ${accused_id}")" == human ]]
  [[ "$(network_shadow_bans)" == 1 ]]

  ! c GET "/admin/shadow-ban/$(ban_token)" || exit 1
  [[ "$(network_shadow_bans)" == 1 ]]

  c GET "/admin/ban/$(ban_token)"
  [[ "$(q "select count(*) from person where id = ${accused_id}")" == 0 ]]
}

shadow_ban_link_shadow_bans_the_reporter () {
  setup

  local reporter_id
  reporter_id=$(q "select id from person where email = 'reporter@gmail.com'")

  set_gold false "id = ${reporter_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  local token
  token=$(q "select token from banned_person_admin_token where person_id = ${reporter_id}")

  c GET "/admin/shadow-ban-link/${token}"
  c GET "/admin/shadow-ban/${token}"
  [[ "$(q "select shadow_banned_by from person where id = ${reporter_id}")" == human ]]
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(network_shadow_bans)" == 1 ]]
}

shadow_ban_link_shadow_bans_gold_users () {
  setup

  set_gold true "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/shadow-ban/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == t ]]
  [[ "$(network_shadow_bans)" == 1 ]]
}

shadow_ban_link_expires () {
  setup

  set_gold false "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  q "update banned_person_admin_token set expires_at = NOW() - interval '1 day'"
  ! c GET "/admin/shadow-ban-link/$(ban_token)" || exit 1
  ! c GET "/admin/shadow-ban/$(ban_token)" || exit 1
  [[ "$(accused_is_shadow_banned)" == f ]]
}

accused_required_level () {
  q "select automod_required_verification_level_id from person where id = ${accused_id}"
}

count_underage_report_emails () {
  get_emails | grep -c 'Report: .* \[member report\] \[underage\]"$' || true
}

accused_requires_age_verification () {
  q "select age_verification_required_at is not null from person where id = ${accused_id}"
}

mark_safe_link_undoes_the_high_risk_models_actions () {
  setup

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  q "update person
     set required_verification_level_id = 3,
         pre_automod_verification_level_id = 2,
         automod_required_verification_level_id = 3,
         age_verification_required_at = now(),
         shadow_banned_at = now(),
         shadow_banned_by = 'model'
     where id = ${accused_id}"
  q "insert into network_activity (network, shadow_bans)
     select distinct network(set_masklen(ip_address,
       case family(ip_address) when 4 then 24 else 64 end)), 1
     from duo_session
     where person_id = ${accused_id} and ip_address is not null
     on conflict (network) do update set shadow_bans = 1"
  [[ "$(network_shadow_bans)" == 1 ]]

  c GET "/admin/mark-safe-link/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == t ]]
  [[ "$(accused_required_level)" == 3 ]]
  [[ "$(accused_requires_age_verification)" == t ]]

  c GET "/admin/mark-safe/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(accused_required_level)" == 1 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
  [[ "$(q "select required_verification_level_id from person where id = ${accused_id}")" == 2 ]]
  [[ "$(network_shadow_bans)" == 0 ]]
  [[ "$(q "select count(*) from marked_safe")" == 0 ]]
}

mark_safe_link_undoes_report_automod () {
  setup_trustworthy_reporters

  set_gold false "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "this is a scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "obviously a bot" }'
  [[ "$(q "select shadow_banned_by from person where id = ${accused_id}")" == human ]]
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(network_shadow_bans)" == 1 ]]

  c GET "/admin/mark-safe/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(accused_required_level)" == 1 ]]
  [[ "$(network_shadow_bans)" == 0 ]]
  [[ "$(q "select source || ': ' || violation from marked_safe")" == \
    'member report: fake' ]]

  q "delete from skipped where object_person_id = ${accused_id}"
  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer again" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "still a bot" }'
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(accused_required_level)" == 1 ]]

  q "delete from skipped where object_person_id = ${accused_id}"
  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "they are 16" }'
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(accused_requires_age_verification)" == t ]]
}

mark_safe_link_lifts_human_shadow_bans () {
  setup

  set_gold false "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "n/a" }'

  c GET "/admin/shadow-ban/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == t ]]
  [[ "$(network_shadow_bans)" == 1 ]]

  c GET "/admin/mark-safe/$(ban_token)"
  [[ "$(accused_is_shadow_banned)" == f ]]
  [[ "$(network_shadow_bans)" == 0 ]]
}

mark_safe_link_expires () {
  setup

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  q "update banned_person_admin_token set expires_at = NOW() - interval '1 day'"
  ! c GET "/admin/mark-safe-link/$(ban_token)" || exit 1
  ! c GET "/admin/mark-safe/$(ban_token)" || exit 1
  [[ "$(q "select count(*) from marked_safe")" == 0 ]]
}

# Gold users are never automatically shadow banned
automod_spares_gold_users () {
  setup_trustworthy_reporters

  set_gold true "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# Reports from untrustworthy reporters don't count toward the automod
automod_ignores_untrustworthy_reporters () {
  setup_trustworthy_reporters

  # The first reporter is brand new; the second is shadow banned
  q "update person
     set sign_up_time = now()
     where email = 'reporter@gmail.com'"
  q "update person
     set shadow_banned_at = now(), shadow_banned_by = 'human'
     where email = 'reporter2@gmail.com'"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# Reports whose reasons don't match the bot regex don't count toward the automod
automod_ignores_non_bot_reports () {
  setup_trustworthy_reporters

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "rude to me" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bad vibes" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# A reporter with too short a bio isn't trustworthy
automod_ignores_reporters_with_short_bio () {
  setup_trustworthy_reporters

  q "update person set about = 'short' where email = 'reporter2@gmail.com'"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# A reporter who's messaged too few people isn't trustworthy
automod_ignores_reporters_who_messaged_few_people () {
  setup_trustworthy_reporters

  q "delete from messaged
     where subject_person_id =
       (select id from person where email = 'reporter2@gmail.com')"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# A reporter who's answered too few questions isn't trustworthy
automod_ignores_reporters_who_answered_few_questions () {
  setup_trustworthy_reporters

  q "update person set count_answers = 9 where email = 'reporter2@gmail.com'"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# An unverified reporter isn't trustworthy
automod_ignores_unverified_reporters () {
  setup_trustworthy_reporters

  q "update person set verification_level_id = 1 where email = 'reporter2@gmail.com'"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'

  [[ "$(accused_is_shadow_banned)" == f ]]
}

# Mods and admins are trustworthy whatever their account looks like
automod_trusts_mods_and_admins () {
  setup

  ../util/create-user.sh 'reporter2@gmail.com' 0 0

  q "update person set roles = '{mod}' where email = 'reporter@gmail.com'"
  q "update person set roles = '{admin}' where email = 'reporter2@gmail.com'"

  set_gold false "id = ${accused_id}"

  assume_role 'reporter@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "scammer" }'
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(accused_is_shadow_banned)" == f ]]

  assume_role 'reporter2@gmail.com'
  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "bot" }'
  [[ "$(accused_is_shadow_banned)" == t ]]
}

bot_report_requires_verification () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "obviously a bot" }'
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
}

underage_report_requires_age_verification () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "They are a minor and arent 18" }'
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(accused_requires_age_verification)" == t ]]
}

underage_report_requires_age_verification_of_the_verified () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  q "update person set verification_level_id = 3 where id = ${accused_id}"

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "underage" }'
  [[ "$(accused_required_level)" == 1 ]]
  [[ "$(accused_requires_age_verification)" == t ]]
}

underage_report_requires_verification_of_the_unverified_who_passed_an_age_check () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  q "update person set age_verified_at = now() where id = ${accused_id}"

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "underage" }'
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
}

underage_report_only_emails_about_the_age_verified () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  q "update person
     set verification_level_id = 3, age_verified_at = now(),
         automod_required_verification_level_id = 2
     where id = ${accused_id}"
  delete_emails

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "underage" }'
  [[ "$(accused_required_level)" == 2 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
  [[ "$(accused_is_shadow_banned)" == f ]]

  assert_eventually 1 count_underage_report_emails
}

other_reports_do_not_require_verification () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "rude to me" }'
  [[ "$(accused_required_level)" == 1 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
}

unverified_reporters_do_not_require_verification () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  q "update person set verification_level_id = 1 where email = 'reporter@gmail.com'"

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "underage" }'
  [[ "$(accused_required_level)" == 1 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
}

reporters_with_short_bio_do_not_require_verification () {
  setup_trustworthy_reporters
  assume_role 'reporter@gmail.com'

  q "update person set about = 'short' where email = 'reporter@gmail.com'"

  jc POST "/skip/by-uuid/${accused_uuid}" -d '{ "report_reason": "underage" }'
  [[ "$(accused_required_level)" == 1 ]]
  [[ "$(accused_requires_age_verification)" == f ]]
}

# Execute tests
bot_report_requires_verification
underage_report_requires_age_verification
underage_report_requires_age_verification_of_the_verified
underage_report_requires_verification_of_the_unverified_who_passed_an_age_check
underage_report_only_emails_about_the_age_verified
other_reports_do_not_require_verification
unverified_reporters_do_not_require_verification
reporters_with_short_bio_do_not_require_verification
automod_shadow_bans_after_two_bot_reports
automod_spares_gold_users
shadow_ban_link_shadow_bans_the_accused
shadow_ban_link_shadow_bans_the_reporter
shadow_ban_link_shadow_bans_gold_users
shadow_ban_link_expires
mark_safe_link_undoes_the_high_risk_models_actions
mark_safe_link_undoes_report_automod
mark_safe_link_lifts_human_shadow_bans
mark_safe_link_expires
automod_ignores_untrustworthy_reporters
automod_ignores_non_bot_reports
automod_ignores_reporters_with_short_bio
automod_ignores_reporters_who_messaged_few_people
automod_ignores_reporters_who_answered_few_questions
automod_ignores_unverified_reporters
automod_trusts_mods_and_admins
bans_work_despite_no_active_sessions
no_otp_when_email_banned
no_otp_when_ip_banned
sign_in_when_ip_banned
otp_when_others_are_banned
ban_expiry
ban_token_expiry
photo_token_expiry
specific_person_is_banned
specific_photo_is_banned

tear_down
