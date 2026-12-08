# Labelling rubric: does the sender indicate they are under 18?

Duolicious is a dating app for adults (18+). We are building a child-safety
filter that spots members who reveal, in their own messages, that they are
probably under 18, so that moderators can check their account. Reports go to
human moderators, who make the final decision.

Each item shows one TARGET message written by ME (the member being assessed),
the messages just BEFORE and AFTER it in the same conversation (ME is that
member, THEM is the person they're talking to), the age ME claims on their
profile at the time, and ME's profile self-summary.

Decide, using everything shown, whether the TARGET message (read in its
context) is ME indicating that ME is currently under 18.

## Labels

- `yes`: the TARGET message, in context, clearly or strongly indicates ME is
  under 18 right now. Examples of the kind of thing that counts (they are
  invented, not real):
  - stating an age under 18: "im 16", "I'm only 17", "15 lol" as an answer
    to "how old are you?" (the answer may be in the TARGET while the question
    is in BEFORE)
  - "I'm not 18", "I'm not 18 yet", "I'm a minor", "I'm underage"
  - "I'm too young for this site", "I'm younger than my profile says",
    "I put a fake birthday", "I lied about my age to sign up"
  - "I got banned before because of my age", "they banned me for being
    underage" (even if ME now claims to be 18)
  - "I'm a junior in high school", "I'm in 10th grade", "I'm in year 11",
    "I'm doing my GCSEs" (with nothing suggesting ME is an adult, such as a
    teacher or a parent)
  - "I turn 18 in March" when that birthday is still in the future
  - multi-message admissions where TARGET completes it (THEM: "wait how old
    are you really" / ME: "younger than it says")
- `maybe`: a real but weak or ambiguous signal about ME's age itself, worth a
  moderator's look but not clear. Examples: "I'm basically a kid" when it
  might be literal; "I'm younger than you think"; a stated age under 18 that
  might be a joke or a quote; evasive answers to age questions ("does it
  matter", "guess") that THEM reads as underage. Going to school, sitting
  exams or living with parents is not enough on its own (see `no`).
- `no`: anything else. In particular:
  - ages from the past: "when I was 16", "14 year old me", "I've been doing
    this since I was 13"
  - other people's ages: "my brother is 15", "she's 17", "my 16 year old"
  - adults mentioning school as adults: university, college, teachers,
    parents of school children, "back in high school"
  - jokes that clearly aren't literal: "I'm 12 mentally", "my humour is that
    of a 13 year old", "I'm a minor inconvenience"
  - numbers that aren't ages: "17 minutes", "top 15", "16 messages"
  - ME saying they're 18 or over, including birthdays: "I'm 18", "I just
    turned 18", "I turned 18 last month", "turning 19 on the 14th", "I'll be
    20 in March"
  - ME asking THEM about THEIR age, or guessing it: "15?" as a guess at how
    old THEM is
  - school, exams or parents with no stated age and no school year below the
    final one: "at school rn", "I have exams next week", "still in high
    school", "final year", "senior year", "doing my A levels", "my mom took
    my phone". Many members are 18 or 19 and still at school
  - THEM saying ME seems young, when ME doesn't agree or confirm it

Judge ME, not THEM. If only THEM reveals being under 18, label `no` (that
member is assessed when their own messages are labelled).

## Kind

For `yes` and `maybe`, also give the kind of signal (one of):
`stated_age`, `minor_status` (minor/underage/not 18), `school_year`,
`age_question_answer`, `younger_than_profile`, `banned_for_age`,
`birthday_countdown`, `implied`, `other`.
For `no`, use `none`.

## Content you must skip

Items were filtered to exclude sexual content. If an item nevertheless
contains sexual content involving ME or THEM, label it `skip` with kind
`none` and move on without describing it.
