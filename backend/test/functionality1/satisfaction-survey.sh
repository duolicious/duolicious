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

first=$(( (4 - (person_id + 1) % 4) % 4 ))
asked_first="${moments[first]}"
asked_second="${moments[first + 4]}"
never_asked="${moments[first + 1]}"

survey () {
  jc POST /satisfaction-survey -d "{ \"moment\": \"$1\" }"
}

answer () {
  jc POST /satisfaction-survey/answer -d "{ \"moment\": \"$1\", \"rating\": $2 }"
}

! survey 'bogus' || exit 1

[[ "$(survey "$never_asked")" == false ]]
[[ "$(survey "$asked_first")" == true ]]
[[ "$(survey "$asked_first")" == false ]]
[[ "$(survey "$asked_second")" == false ]]

[[ "$(q "select count(*) from satisfaction_survey")" == 1 ]]

! answer "$asked_first" 6 || exit 1
! answer "$asked_first" 0 || exit 1

answer "$asked_first" 4
answer "$asked_first" 1

[[ "$(q "select rating from satisfaction_survey")" == 4 ]]

q "update satisfaction_survey set shown_at = now() - interval '15 days'"

[[ "$(survey "$asked_second")" == true ]]

answer "$asked_second" null

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where moment = '$asked_second'
  and rating is null
  and answered_at is not null
")" == 1 ]]

q "delete from satisfaction_survey"

survey "$asked_first" &
survey "$asked_second" &
wait

[[ "$(q "select count(*) from satisfaction_survey")" == 1 ]]

c DELETE /account

[[ "$(q "
  select count(*)
  from satisfaction_survey
  where person_id is null
")" == 1 ]]
