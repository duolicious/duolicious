#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from duo_session"
q "delete from person"
q "delete from onboardee"
q "delete from satisfaction_survey"

../util/create-user.sh 'survey@gmail.com' 0 0
assume_role 'survey@gmail.com'

survey_until_shown () {
  for _ in $(seq 200)
  do
    if [[ "$(jc POST /satisfaction-survey -d "{ \"moment\": \"$1\" }")" == true ]]
    then
      return
    fi
  done
  return 1
}

! jc POST /satisfaction-survey -d '{ "moment": "bogus" }'

survey_until_shown 'app open'

for _ in $(seq 50)
do
  [[ "$(jc POST /satisfaction-survey -d '{ "moment": "app open" }')" == false ]]
  [[ "$(jc POST /satisfaction-survey -d '{ "moment": "verification" }')" == false ]]
done

[[ "$(q "select count(*) from satisfaction_survey")" == 1 ]]

! jc POST /satisfaction-survey/answer -d '{ "moment": "app open", "rating": 6 }'
! jc POST /satisfaction-survey/answer -d '{ "moment": "app open", "rating": 0 }'

jc POST /satisfaction-survey/answer -d '{ "moment": "app open", "rating": 4 }'
jc POST /satisfaction-survey/answer -d '{ "moment": "app open", "rating": 1 }'

[[ "$(q "select rating from satisfaction_survey where moment = 'app open'")" == 4 ]]

q "update satisfaction_survey set shown_at = now() - interval '15 days'"

survey_until_shown 'verification'

jc POST /satisfaction-survey/answer -d '{ "moment": "verification", "rating": null }'

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where moment = 'verification'
  and rating is null
  and answered_at is not null
")" == 1 ]]

c DELETE /account

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where person_id is null
")" == 2 ]]
