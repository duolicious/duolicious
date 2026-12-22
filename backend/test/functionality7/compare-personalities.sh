#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from duo_session"
q "delete from person"
q "delete from onboardee"
q "delete from undeleted_photo"

../util/create-user.sh viewer 0
../util/create-user.sh prospect 0

prospect_id=$(q "select id from person where email = 'prospect@example.com'")

percentages () {
  c GET "/compare-personalities/$prospect_id/$1" | jq -c "map(.$2)"
}

echo 'People with fewer than 50 answers have no scores'
assume_role prospect
for i in {1..49}
do
  answer "$i" true true
done

assume_role viewer
[[ "$(percentages mbti prospect_percentage)" = '[null,null,null,null]' ]]

echo 'The 50th answer gives them scores, highest first'
assume_role prospect
answer 50 true true

assume_role viewer
for topic in mbti big5 attachment politics other
do
  jq -e 'length > 0 and all(0 <= . and . <= 100) and . == (sort | reverse)' \
    <<< "$(percentages "$topic" prospect_percentage)"
done

echo 'The viewer still has none'
[[ "$(percentages mbti person_percentage)" = '[null,null,null,null]' ]]
