#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from person"
q "delete from club"

../util/create-user.sh user1 0 0
../util/create-user.sh user2 0 0

answer_vector_sum () {
  q "select answer_vector_sum from person where name = '$1'"
}

zero_sum=$(q "select array_full(64, 0)")

# A sum that was never built stays unbuilt
assume_role user1
answer 1 true true
[[ "$(answer_vector_sum user1)" = "" ]]
jc DELETE /answer -d '{ "question_id": 1 }'

# Built sums follow every answer change
q "update person set answer_vector_sum = array_full(64, 0)"

assume_role user1
answer 1 true true
answer 2 false true

assume_role user2
answer 2 false true
answer 1 false true
answer 1 null true
answer 1 true true
answer 3 true true
jc DELETE /answer -d '{ "question_id": 3 }'

[[ "$(answer_vector_sum user1)" != "$zero_sum" ]]
[[ "$(answer_vector_sum user1)" = "$(answer_vector_sum user2)" ]]
[[ "$(q "select round(vector_norm(answer_vector)::numeric, 4) from person where name = 'user1'")" = \
   "$(q "select round((ln(ln(2 + 1) + 1) / ln(ln(250 + 1) + 1))::numeric, 4)")" ]]

# Removing every answer gives the zero vector
assume_role user1
jc DELETE /answer -d '{ "question_id": 1 }'
jc DELETE /answer -d '{ "question_id": 2 }'
[[ "$(answer_vector_sum user1)" = "$zero_sum" ]]
[[ "$(q "select answer_vector = array_full(64, 0)::vector from person where name = 'user1'")" = t ]]
