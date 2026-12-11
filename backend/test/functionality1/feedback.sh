#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

q "delete from duo_session"
q "delete from person"
q "delete from onboardee"

../util/create-user.sh 'feedback@gmail.com' 0 0
assume_role 'feedback@gmail.com'

person_id=$(q "select id from person where email = 'feedback@gmail.com'")

! jc POST /feedback -d '{ "message": "   " }'

delete_emails

jc POST /feedback -d '{ "message": "  The app is <great>  " }'

email=$(curl -s 'http://localhost:8025/api/v1/messages' | jq '.[0].Content.Headers')

[[ "$(jq -r '.To[0]' <<< "$email")" == 'support@duolicious.app' ]]
[[ "$(jq -r '."Reply-To"[0]' <<< "$email")" == 'feedback@gmail.com' ]]
[[ "$(jq -r '.Subject[0]' <<< "$email")" == "Feedback from ${person_id}" ]]
get_emails | grep -F 'The app is &lt;great&gt;'
