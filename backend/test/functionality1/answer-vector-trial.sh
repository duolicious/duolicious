#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from person"
q "delete from club"

../util/create-user.sh user1 40 0
../util/create-user.sh user2 0 0
../util/create-user.sh user3 0 0

q "
  update person
  set
    personality = user1.personality,
    answer_vector = array(
      select -x from unnest(user1.answer_vector::real[]) as x)::vector
  from person as user1
  where user1.name = 'user1' and person.name = 'user2'"

user2_uuid=$(q "select uuid from person where name = 'user2'")
user3_uuid=$(q "select uuid from person where name = 'user3'")

personality_percentage=$(q "
  select clamp(0, 99, 100 * (1 + vector_norm(personality) ^ 2) / 2)::smallint
  from person
  where name = 'user1'")

opposite_percentage=$(q "
  select clamp(0, 99, 50 * (1 + least(
    -0.64 * vector_norm(answer_vector) ^ 2,
    tanh(0.23 - 1.39 * vector_norm(answer_vector) ^ 2))))::smallint
  from person
  where name = 'user1'")

[[ "$opposite_percentage" -gt 0 ]]

profile_percentage () {
  c GET "/prospect-profile/$1" | jq -r .match_percentage
}

search_percentage () {
  flush_redis
  c GET '/search?n=10&o=0' | jq -r ".[] | select(.name == \"$1\") | .match_percentage"
}

search_names () {
  flush_redis
  c GET '/search?n=10&o=0' | jq -r '[.[].name] | join(" ")'
}

quiz_name () {
  flush_redis
  c GET '/search?n=1&o=0' | jq -r '.[].name'
}

assume_role user1

# New members see the answer vector's percentages
[[ "$(profile_percentage "$user2_uuid")" = "$opposite_percentage" ]]

# Members who signed up before the answer vector still see the personality
# model's
q "update person set answer_vector_trial = false where name = 'user1'"

[[ "$(profile_percentage "$user2_uuid")" = "$personality_percentage" ]]
[[ "$(search_percentage user2)" = "$personality_percentage" ]]
[[ "$(search_names)" = "user2 user3" ]]

# Their percentages move to the answer vector's over a week
q "update answer_vector_blend set started_at = now() - interval '3.5 days'"

halfway_percentage=$(profile_percentage "$user2_uuid")
(( halfway_percentage * 2 - personality_percentage - opposite_percentage <= 1 ))
(( halfway_percentage * 2 - personality_percentage - opposite_percentage >= -1 ))
[[ "$(search_percentage user2)" = "$halfway_percentage" ]]

q "update answer_vector_blend set started_at = now() - interval '8 days'"

[[ "$(profile_percentage "$user2_uuid")" = "$opposite_percentage" ]]
[[ "$(search_names)" = "user3 user2" ]]

q "update answer_vector_blend set started_at = now()"

# Members in the trial see the answer vector's
q "update person set answer_vector_trial = true where name = 'user1'"

[[ "$(profile_percentage "$user2_uuid")" = "$opposite_percentage" ]]
[[ "$(search_percentage user2)" = "$opposite_percentage" ]]
[[ "$(search_names)" = "user3 user2" ]]
[[ "$(profile_percentage "$user3_uuid")" = 50 ]]

# A slightly dissimilar member shows a lower percentage than a member with no
# answers, and ranks below them
q "
  update person
  set answer_vector = array(
    select x * 0.1 from unnest(answer_vector::real[]) as x)::vector
  where name = 'user2'"

slight_percentage=$(profile_percentage "$user2_uuid")
[[ "$slight_percentage" -lt 50 ]]
[[ "$slight_percentage" -gt "$opposite_percentage" ]]
[[ "$(search_names)" = "user3 user2" ]]
[[ "$(quiz_name)" = user3 ]]
