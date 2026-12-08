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

person_id=$(q "select id from person where email = 'survey@gmail.com'")

moments=(
  'mutual conversation'
  'intro reply'
  'club invite'
  'relationship'
  'qa answers'
  'verification'
  'gold purchase'
  'app open'
)

asked_index=$(( (8 - (person_id + 1) % 8) % 8 ))
asked="${moments[asked_index]}"
never_asked="${moments[(asked_index + 1) % 8]}"

survey () {
  jc POST /satisfaction-survey -d "{ \"moment\": \"$1\" }"
}

answer () {
  jc POST /satisfaction-survey/answer -d "{ \"rating\": $1 }"
}

! survey 'bogus' || exit 1

[[ "$(survey "$never_asked")" == false ]]
[[ "$(survey "$asked")" == true ]]
[[ "$(survey "$asked")" == false ]]

[[ "$(q "select count(*) from satisfaction_survey")" == 1 ]]

! answer 6 || exit 1
! answer 0 || exit 1

answer 4
answer 1

[[ "$(q "select rating from satisfaction_survey")" == 4 ]]

q "delete from satisfaction_survey"

survey "$asked" &
survey "$asked" &
wait

[[ "$(q "select count(*) from satisfaction_survey")" == 1 ]]

answer null

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where moment = '$asked'
  and rating is null
  and answered_at is not null
")" == 1 ]]

c DELETE /account

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where person_id is null
")" == 1 ]]
