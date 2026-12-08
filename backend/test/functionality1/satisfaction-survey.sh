#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from duo_session"
q "delete from person"
q "delete from onboardee"

../util/create-user.sh 'survey@gmail.com' 0 0
assume_role 'survey@gmail.com'

person_id=$(q "select id from person where email = 'survey@gmail.com'")

survey_until_shown () {
  for _ in $(seq 200)
  do
    local id=$(jc POST /satisfaction-survey -d "{ \"moment\": \"$1\" }" | jq -r '.id // empty')
    if [[ -n "$id" ]]
    then
      echo "$id"
      return
    fi
  done
  return 1
}

! jc POST /satisfaction-survey -d '{ "moment": "bogus" }'

app_open_id=$(survey_until_shown 'app open')

for _ in $(seq 50)
do
  jc POST /satisfaction-survey -d '{ "moment": "app open" }'
  jc POST /satisfaction-survey -d '{ "moment": "verification" }'
done

[[ "$(q "select count(*) from satisfaction_survey")" == 1 ]]

! jc POST "/satisfaction-survey/${app_open_id}" -d '{ "rating": 6 }'
! jc POST "/satisfaction-survey/${app_open_id}" -d '{ "rating": 0 }'

jc POST "/satisfaction-survey/${app_open_id}" -d '{ "rating": 4 }'
jc POST "/satisfaction-survey/${app_open_id}" -d '{ "rating": 1 }'

[[ "$(q "select rating from satisfaction_survey where id = ${app_open_id}")" == 4 ]]

q "update satisfaction_survey set shown_at = now() - interval '15 days'"

verification_id=$(survey_until_shown 'verification')

jc POST "/satisfaction-survey/${verification_id}" -d '{ "rating": null }'

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where id = ${verification_id}
  and person_id = ${person_id}
  and rating is null
  and answered_at is not null
")" == 1 ]]
