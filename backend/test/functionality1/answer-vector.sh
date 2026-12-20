#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from person"
q "delete from club"

../util/create-user.sh user1 40 0
../util/create-user.sh user2 40 0
../util/create-user.sh user3 0 0

user2_uuid=$(q "select uuid from person where name = 'user2'")
user3_uuid=$(q "select uuid from person where name = 'user3'")

percentage () {
  local column=$1
  local prospect=$2

  q "
    select clamp(0, 99, 100 * (1 - (viewer.$column <#> prospect.$column)) / 2)::smallint
    from person as viewer, person as prospect
    where viewer.name = 'user1' and prospect.name = '$prospect'"
}

profile_percentage () {
  c GET "/prospect-profile/$1" | jq -r .match_percentage
}

search_percentage () {
  flush_redis
  c GET '/search?n=10&o=0' | jq -r ".[] | select(.name == \"$1\") | .match_percentage"
}

# Answering builds the vector; no answers leave the zero vector
[[ "$(q "select answer_vector_sum is not null from person where name = 'user2'")" = t ]]
[[ "$(q "select answer_vector = array_full(64, 0)::vector from person where name = 'user3'")" = t ]]

assume_role user1

# Outside the trial, members see the personality model's percentages
[[ "$(profile_percentage "$user2_uuid")" = "$(percentage personality user2)" ]]
[[ "$(search_percentage user2)" = "$(percentage personality user2)" ]]

# In the trial, they see the answer vector's
q "update person set answer_vector_trial = true where name = 'user1'"

[[ "$(profile_percentage "$user2_uuid")" = "$(percentage answer_vector user2)" ]]
[[ "$(search_percentage user2)" = "$(percentage answer_vector user2)" ]]
[[ "$(profile_percentage "$user3_uuid")" = 50 ]]

# Folding answer changes into the running sum gives the same vector as
# building it from every answer
jc DELETE /answer -d '{ "question_id": 3 }'
q "update person set answer_vector_sum = null where name = 'user1'"
answer 1 true true
answer 2 false true
built=$(q "select answer_vector_sum from person where name = 'user1'")

answer 1 false true
answer 1 null true
answer 1 true true
answer 3 true true
jc DELETE /answer -d '{ "question_id": 3 }'
[[ "$(q "select answer_vector_sum from person where name = 'user1'")" = "$built" ]]
