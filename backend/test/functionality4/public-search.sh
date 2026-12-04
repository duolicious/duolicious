#!/usr/bin/env bash

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$script_dir"

source ../util/setup.sh

set -xe

# Anonymous GET /public-search. The cache is flushed first so the result is
# always derived from the current database.
public_search () {
  flush_redis
  SESSION_TOKEN="" c GET "/public-search$1"
}

setup () {
  q "delete from duo_session"
  q "delete from person"
  q "delete from onboardee"
  q "delete from undeleted_photo"

  ../util/create-user.sh user1 0
  ../util/create-user.sh user2 0
  ../util/create-user.sh user3 0

  q "update person set public_profile = true"
}

returns_public_profiles () {
  setup

  j_assert_length "$(public_search)" 3
}

excludes_non_public_profiles () {
  setup

  q "update person set public_profile = false where email = 'user1@example.com'"

  j_assert_length "$(public_search)" 2
}

excludes_deactivated_and_shadow_banned () {
  setup

  q "update person set activated = false where email = 'user1@example.com'"
  q "update person set shadow_banned_at = now(), shadow_banned_by = 'human' where email = 'user2@example.com'"

  j_assert_length "$(public_search)" 1
}

excludes_long_offline () {
  setup

  q "
    update person
    set last_online_time = now() - interval '8 days'
    where email = 'user1@example.com'"

  j_assert_length "$(public_search)" 2
}

excludes_nsfw_photos () {
  setup

  q "delete from person where email = 'user1@example.com'"
  ../util/create-user.sh user1 0 1
  q "update person set public_profile = true"

  q "update photo set nsfw_score_v2 = 0.5"
  j_assert_length "$(public_search)" 3

  q "update photo set nsfw_score_v2 = 0.51"
  j_assert_length "$(public_search)" 2
}

pagination_limits_and_offsets () {
  setup

  j_assert_length "$(public_search '?n=10&o=0')" 3

  local page1=$(public_search '?n=2&o=0')
  j_assert_length "$page1" 2

  local page2=$(public_search '?n=2&o=2')
  j_assert_length "$page2" 1

  # The two pages together cover every profile exactly once.
  local distinct=$(
    echo "$page1 $page2" | jq -s 'add | map(.prospect_uuid) | unique | length'
  )
  [[ "$distinct" -eq 3 ]]
}

defaults_to_first_page () {
  setup

  # No params is equivalent to n=10, o=0.
  local default=$(public_search | jq -S .)
  local explicit=$(public_search '?n=10&o=0' | jq -S .)
  [[ "$default" == "$explicit" ]]
}

rejects_n_above_fifty () {
  setup

  ! public_search '?n=51&o=0' || exit 1
}

person_id () {
  q "select id from person where email = '$1@example.com'"
}

uuid_order () {
  jq -r 'map(.prospect_uuid) | join(" ")'
}

uuids () {
  q "
    select string_agg(uuid::text, ' ' order by ordinality)
    from unnest(string_to_array('$*', ' ')) with ordinality as email(name)
    join person on person.email = email.name || '@example.com'"
}

sorts_by_visitor_intros () {
  setup

  q "
    insert into person (
      email, normalized_email, name, date_of_birth, coordinates, gender_id,
      about, unit_id, location_short_friendly, location_long_friendly,
      url_slug, location_country
    )
    select
      'visitor' || i || '@example.com', 'visitor' || i || '@example.com',
      'visitor', date_of_birth, coordinates, gender_id, about, unit_id,
      location_short_friendly, location_long_friendly, 'visitor' || i,
      location_country
    from person, generate_series(1, 100) as i
    where email = 'user1@example.com'"

  local user1=$(person_id user1)
  local user2=$(person_id user2)
  local user3=$(person_id user3)

  q "
    update person set verification_level_id = 3 where id in ($user2, $user3)"
  q "
    insert into visited (subject_person_id, object_person_id)
    select visitor.id, prospect.id
    from person as visitor, person as prospect
    where visitor.email like 'visitor%' and prospect.id in ($user2, $user3)"

  q "
    insert into messaged (subject_person_id, object_person_id)
    select visitor.id, prospect.id
    from person as visitor
    join (values ($user1, 4), ($user3, 2), ($user2, 1)) as prospect(id, n)
      on visitor.url_slug in (select 'visitor' || generate_series(1, n))"

  q "
    insert into messaged (subject_person_id, object_person_id, created_at)
    select $user2, id, now() - interval '1 hour'
    from person where url_slug in ('visitor5', 'visitor6')"
  q "
    insert into messaged (subject_person_id, object_person_id)
    select id, $user2 from person where url_slug in ('visitor5', 'visitor6')"

  [[ "$(public_search | uuid_order)" == "$(uuids user1 user2 user3)" ]]

  [[ "$(public_search '?sort_by_visitor_intros=true' | uuid_order)" == \
     "$(uuids user3 user2 user1)" ]]

  q "
    delete from visited
    where object_person_id = $user3
    and subject_person_id = $(person_id visitor100)"

  [[ "$(public_search '?sort_by_visitor_intros=true' | uuid_order)" == \
     "$(uuids user2 user1 user3)" ]]

  q "update person set verification_level_id = 2 where id = $user2"

  [[ "$(public_search '?sort_by_visitor_intros=true' | uuid_order)" == \
     "$(uuids user1 user2 user3)" ]]
}

returns_public_profiles
excludes_non_public_profiles
excludes_deactivated_and_shadow_banned
excludes_long_offline
excludes_nsfw_photos
pagination_limits_and_offsets
defaults_to_first_page
rejects_n_above_fifty
sorts_by_visitor_intros
