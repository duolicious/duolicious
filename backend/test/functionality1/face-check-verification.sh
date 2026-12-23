#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

selfie=$(rand_image)

wait_for_verification_result () {
  local expected_response=$1

  local elapsed=0

  while (( elapsed < 5 ))
  do
    local response=$(jc GET /check-verification)

    if diff <(jq -S . <<< "$response") <(jq -S . <<< "$expected_response")
    then
      return 0
    fi

    sleep 1

    (( elapsed += 1 )) || true
  done

  return 1
}

set_rekognition_response () {
  cat > ../../test/input/rekognition-mock-response-file
}

set_kid_response () {
  cat > ../../test/input/kid-mock-response-file
}

liveness_session_id () {
  jc POST /liveness-session | jq -r .session_id
}

setup () {
  q "delete from person"
  q "delete from verification_job"

  ../util/create-user.sh user1 0 3
  ../util/create-user.sh user2 0 0

  assume_role user1
  jc PATCH /profile-info -d '{ "location": "Austin, Texas, United States" }'

  echo '{ "status": "IN_PROGRESS" }' | set_kid_response

  cat > ../../test/input/verification-mock-response-file <<EOF
{
  "image_1_has_claimed_ethnicity": 1.0
}
EOF
}

rekognition_response () {
  local confidence=$1
  local faces=$2

  cat <<EOF
{
  "GetFaceLivenessSessionResults": {
    "Status": "SUCCEEDED",
    "Confidence": ${confidence},
    "ReferenceImage": { "Bytes": "${selfie}" }
  },
  "DetectFaces": { "FaceDetails": ${faces} },
  "CompareFaces": [99.5, 12.0, null]
}
EOF
}

test_success () {
  setup
  assume_role user1

  rekognition_response 97.0 '[{ "AgeRange": { "Low": 22, "High": 30 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }]' \
    | set_rekognition_response

  local session_id=$(liveness_session_id)

  [[ "$(jc POST "/liveness-session/${session_id}/verify" | jq -S .)" == "$(jq -nS \
    '{status: "queued", message: "Waiting in line for the next face checker."}')" ]]

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"

  [[ "$(q "
    select string_agg(value::text, ',' order by value::float)
    from verification_job, jsonb_each(raw_json::jsonb->'photo_similarity')
  ")" == '0.0,12.0,99.5' ]]

  ! jc POST "/liveness-session/${session_id}/verify" || exit 1
}

test_other_persons_session () {
  setup
  assume_role user1

  local session_id=$(liveness_session_id)

  assume_role user2

  ! jc POST "/liveness-session/${session_id}/verify" || exit 1
}

test_not_live () {
  setup
  assume_role user1

  rekognition_response 60.0 '[{ "AgeRange": { "Low": 22, "High": 30 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }]' \
    | set_rekognition_response

  local session_id=$(liveness_session_id)

  [[ "$(jc POST "/liveness-session/${session_id}/verify" | jq -S .)" == "$(jq -nS \
    '{status: "failure", message: "We couldn’t confirm your face check was done live. Try again somewhere well lit."}')" ]]

  [[ "$(q "select count(*) from verification_job")" == 0 ]]
}

test_failure () {
  local faces=$1
  local message=$2

  setup
  assume_role user1

  rekognition_response 97.0 "$faces" | set_rekognition_response

  jc POST "/liveness-session/$(liveness_session_id)/verify"

  wait_for_verification_result "$(cat <<EOF
{
  "message": "${message}",
  "status": "failure",
  "verified_age": false,
  "verified_ethnicity": false,
  "verified_gender": false,
  "verified_photos": {
    "1": false,
    "2": false,
    "3": false
  }
}
EOF
)"
}

unverified_result () {
  local status=$1
  local message=$2

  cat <<EOF
{
  "message": "${message}",
  "status": "${status}",
  "verified_age": false,
  "verified_ethnicity": false,
  "verified_gender": false,
  "verified_photos": {
    "1": false,
    "2": false,
    "3": false
  }
}
EOF
}

age_check_result () {
  unverified_result \
    age-check 'Confirm you’re 18 or older to finish getting verified.'
}

age_check_props () {
  local country_code=$1
  local subdivision_code=$2
  local challenge_id=${3:-null}
  local date_of_birth
  local email

  date_of_birth=$(q "select date_of_birth from person where name = 'user1'")
  email=$(q "select email from person where name = 'user1'")

  jq -nS \
    --arg country_code "$country_code" \
    --arg subdivision_code "$subdivision_code" \
    --arg date_of_birth "$date_of_birth" \
    --arg email "$email" \
    --argjson challenge_id "$challenge_id" \
    '{
      country_code: $country_code,
      subdivision_code: $subdivision_code,
      date_of_birth: $date_of_birth,
      email: $email,
      challenge_id: $challenge_id
    }'
}

claim_age_check () {
  jc POST /age-check/claim -d '{ "claim_token": "kclm_test" }'
}

reach_age_check () {
  rekognition_response 97.0 '[{ "AgeRange": { "Low": 20, "High": 26 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }]' \
    | set_rekognition_response

  jc POST "/liveness-session/$(liveness_session_id)/verify"
}

start_age_check () {
  setup
  assume_role user1

  reach_age_check

  wait_for_verification_result "$(age_check_result)"

  ! jc POST /age-check/finish || exit 1

  [[ "$(jc POST /age-check | jq -S .)" == "$(age_check_props US US-TX)" ]]

  claim_age_check

  local challenge_id
  challenge_id=$(q "select kid_verification_id from verification_job")

  [[ "$(jc POST /age-check | jq -S .)" == \
    "$(age_check_props US US-TX "\"$challenge_id\"")" ]]

  assume_role user2

  ! jc POST /age-check || exit 1
  ! claim_age_check || exit 1
  ! jc POST /age-check/finish || exit 1

  assume_role user1
}

test_no_age_check_where_not_required () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "location": "Berlin, Berlin, Germany" }'

  reach_age_check

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"
}

test_age_check_jurisdiction_by_place () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "location": "São Paulo, São Paulo, Brazil" }'

  reach_age_check

  wait_for_verification_result "$(age_check_result)"

  [[ "$(jc POST /age-check | jq -S .)" == "$(age_check_props BR BR-SP)" ]]
}

test_age_check_pass () {
  start_age_check

  echo '{ "status": "PASS", "verifiedAge": 30 }' | set_kid_response

  [[ "$(jc POST /age-check/finish | jq -S .)" == "$(jq -nS \
    '{status: "queued", message: "Finishing your verification."}')" ]]

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"

  [[ "$(q "select kid_verification_id is not null and age_checked from verification_job")" == t ]]
  [[ "$(q "select age_verified_at is not null from person where name = 'user1'")" == t ]]
}

test_age_check_pass_found_on_restart () {
  start_age_check

  echo '{ "status": "PASS", "verifiedAge": 30 }' | set_kid_response

  [[ "$(jc POST /age-check | jq -S .)" == "$(jq -nS \
    '{status: "queued", message: "Finishing your verification."}')" ]]

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"
}

test_age_check_fail () {
  start_age_check

  echo '{ "status": "FAIL" }' | set_kid_response

  [[ "$(jc POST /age-check/finish | jq -S .)" == "$(jq -nS \
    '{status: "failure", message: "Our AI couldn’t verify your age."}')" ]]

  wait_for_verification_result "$(unverified_result \
    failure 'Our AI couldn’t verify your age.')"
}

test_age_check_pass_under_18 () {
  start_age_check

  echo '{ "status": "PASS", "verifiedAge": 17 }' | set_kid_response

  [[ "$(jc POST /age-check/finish | jq -S .)" == "$(jq -nS \
    '{status: "failure", message: "Our AI couldn’t verify your age."}')" ]]

  [[ "$(q "select age_checked from verification_job")" == f ]]
  [[ "$(q "select age_verified_at is null from person where name = 'user1'")" == t ]]
}

test_age_check_pending () {
  start_age_check

  echo '{ "status": "IN_PROGRESS" }' | set_kid_response

  [[ "$(jc POST /age-check/finish | jq -S .)" == "$(jq -nS \
    '{status: "age-check", message: "Confirm you’re 18 or older to finish getting verified."}')" ]]

  wait_for_verification_result "$(age_check_result)"
}

test_moving_during_age_check () {
  start_age_check

  jc PATCH /profile-info -d '{ "location": "Berlin, Berlin, Germany" }'

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"
}

look_underage () {
  rekognition_response 97.0 '[{ "AgeRange": { "Low": 14, "High": 21 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }]' \
    | set_rekognition_response

  jc POST "/liveness-session/$(liveness_session_id)/verify"
}

test_underage_looking_adult_gets_age_check () {
  setup
  assume_role user1

  look_underage

  wait_for_verification_result "$(age_check_result)"

  claim_age_check
  echo '{ "status": "PASS", "verifiedAge": 30 }' | set_kid_response

  jc POST /age-check/finish

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"
}

test_underage_looking_gets_age_check_where_not_required () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "location": "Berlin, Berlin, Germany" }'

  look_underage

  wait_for_verification_result "$(age_check_result)"

  [[ "$(jc POST /age-check | jq -S .)" == "$(age_check_props DE DE-BE)" ]]
}

test_age_verification_required_gets_age_check () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "location": "Berlin, Berlin, Germany" }'
  q "update person set age_verification_required_at = now() where name = 'user1'"

  [[ "$(jc GET /profile-info | jq .age_verification_required)" == true ]]

  reach_age_check

  wait_for_verification_result "$(age_check_result)"

  claim_age_check
  echo '{ "status": "PASS", "verifiedAge": 30 }' | set_kid_response

  jc POST /age-check/finish

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"

  [[ "$(q "select age_verified_at is not null from person where name = 'user1'")" == t ]]
  [[ "$(q "select age_verification_required_at is null from person where name = 'user1'")" == t ]]
  [[ "$(jc GET /profile-info | jq .age_verification_required)" == false ]]
}

test_age_check_passed_on_previous_deploy () {
  setup
  assume_role user1

  q "update person set age_verification_required_at = now() where name = 'user1'"

  reach_age_check

  wait_for_verification_result "$(age_check_result)"

  q "update verification_job set status = 'queued', age_checked = true"

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"

  [[ "$(q "select age_verified_at is not null and age_verification_required_at is null from person where name = 'user1'")" == t ]]
}

test_age_verified_skips_age_check () {
  setup
  assume_role user1

  q "update person set age_verified_at = now() where name = 'user1'"

  look_underage

  wait_for_verification_result "$(cat <<EOF
{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}
EOF
)"
}

face () {
  echo '[{ "AgeRange": { "Low": 22, "High": 30 }, "Gender": { "Value": "'"$1"'", "Confidence": 99.0 } }]'
}

verify_with_face () {
  rekognition_response 97.0 "$(face "$1")" | set_rekognition_response

  jc POST "/liveness-session/$(liveness_session_id)/verify"
}

test_gender_mismatch () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "gender": "Man" }'

  verify_with_face Female

  wait_for_verification_result "$(unverified_result \
    failure 'Our AI couldn’t verify your gender.')"
}

test_other_gender_accepted () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "gender": "Non-binary" }'

  verify_with_face Male

  wait_for_verification_result '{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": false,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}'
}

test_gender_and_ethnicity_match () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "gender": "Woman" }'
  jc PATCH /profile-info -d '{ "ethnicity": "East Asian" }'

  verify_with_face Female

  wait_for_verification_result '{
  "message": "",
  "status": "success",
  "verified_age": true,
  "verified_ethnicity": true,
  "verified_gender": true,
  "verified_photos": {
    "1": true,
    "2": false,
    "3": false
  }
}'
}

test_ethnicity_mismatch () {
  setup
  assume_role user1

  jc PATCH /profile-info -d '{ "ethnicity": "East Asian" }'

  echo '{ "image_1_has_claimed_ethnicity": 0.1 }' \
    > ../../test/input/verification-mock-response-file

  verify_with_face Female

  wait_for_verification_result "$(unverified_result \
    failure 'Our AI couldn’t verify your ethnicity.')"
}

test_success
test_gender_mismatch
test_other_gender_accepted
test_gender_and_ethnicity_match
test_ethnicity_mismatch
test_other_persons_session
test_not_live
test_failure \
  '[{ "AgeRange": { "Low": 22, "High": 30 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }, { "AgeRange": { "Low": 22, "High": 30 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }]' \
  'Our AI thinks there’s more than one person in your photo.'
test_failure \
  '[{ "AgeRange": { "Low": 36, "High": 44 }, "Gender": { "Value": "Female", "Confidence": 99.0 } }]' \
  'Our AI couldn’t verify your age.'
test_age_check_pass
test_age_check_pass_found_on_restart
test_age_check_fail
test_age_check_pass_under_18
test_age_check_pending
test_age_check_jurisdiction_by_place
test_no_age_check_where_not_required
test_underage_looking_adult_gets_age_check
test_underage_looking_gets_age_check_where_not_required
test_moving_during_age_check
test_age_verification_required_gets_age_check
test_age_check_passed_on_previous_deploy
test_age_verified_skips_age_check
