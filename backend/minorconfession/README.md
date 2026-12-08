# Minor-confession classifier

Trains the two models behind `serviceshared/antiabuse/minorconfession`, which
decide whether a chat message reveals that its sender is under 18. This is a
training pipeline, not a service: a developer runs it by hand.

## How the pieces fit

Detection runs in two stages, each time a message is stored:

1. **Stage 1** is `may_confess_minor` in the `stage1` package, a small
   transformer (4 layers, 256 wide) that reads the message alone. It's tuned
   for recall, not precision, and passes about 2.5% of messages to stage 2.
2. **Stage 2** is `is_minor_confession` in the `stage2` package. It reads
   the sender's claimed age and profile summary, the four messages before the
   target, and the target itself. If its score passes the threshold, the
   sender is reported from the bot account. The report includes those
   messages and describes the person the sender was talking to, so a
   moderator can see what triggered it and act on either of them. Its subject is
   tagged `[chat model] [underage]`. Unlike an underage report from a member,
   it doesn't make the sender verify. A sender is reported again for each new
   flagged message, even if they were reported before, by this check or by
   the bio check in `service/cron/profilereporter`. Flagged messages that the
   batcher handles together count once per sender.

Both stages run in the chat server, in a batcher that picks up each message
after it's stored, so they never delay delivery. Stage 1 needs only the
message, so the database is read only for the messages it passes. Stage 2's
input ends each message with a separator token that members can't type, so
text inside one message can't pose as a separate message.

## Labels

`rubric.md` is the labelling rubric. Each item is a target message, its
context, the sender's claimed age and their profile summary. It gets one of
these labels:

- `yes`: the sender clearly says they're under 18. That includes "I turn 18
  in March", "I'm a minor" and a school year below the final one.
- `maybe`: an ambiguous signal about the sender's own age, such as a stated
  age that might be a joke.
- `no`: anything else. That includes "I'm 18", "I just turned 18", the other
  person's age, and school, exams or parents with no stated age or year.
- `skip`: the item shouldn't have been shown. These are left out.

The labelled items aren't in this repository. Senders are split into train
(70%), validation (10%) and test (20%) by a hash of their id, so no sender's
items appear in more than one split.

The first rounds chose items with patterns:

- phrases that confess an age under 18;
- a broader age-related pattern;
- answers to "how old are you"-style questions;
- weak signals such as school, parents or birthdays.

Later rounds added:

- more items from senders labelled `yes`, to find the other ways they gave
  their age away;
- 1,800 items that an earlier stage 1, made of regular expressions, passed
  and an earlier model scored highest, which is where its mistakes cost most;
- 2,091 items that the same stage 1 passed, drawn at random. These make up the
  **live** benchmark below.

The first stage 2 model flagged many items about school, exams or having
turned 18. The rubric was tightened to the form above, and the labels were
brought in line with it:

- the old `yes` and `maybe` labels about school and implied ages were judged
  again;
- every item that model flagged in an 80-day sample was labelled, along with
  the items that retrained candidates ranked highest;
- 2,385 items were chosen by what they say and labelled: adult ages, "turned
  18" and "turning 18", ages in other senses and in the past, school years,
  and "I'm a minor" in several languages.

Some kinds of confession are too rare to learn from real messages. Only 28
training confessions give a school year below the final one, against about
2,400 training items that mention high school harmlessly, and models trained
on those alone missed "I'm a freshman in high school". So stage 2 also trains
on 226 invented exchanges, 94 of them confessions and the rest messages that
look like one. Each appears three times, with the profile summary and earlier
context of a random training item, because a model trained on them without
that context only recognised them without it. These items are used for
training only.

Because the first items were found with patterns, they favour stage 1 models
that use the same patterns. The **fresh** benchmark fixes that. It's a random
sample the size of about four days of messages, in which 6,025 items were
labelled:

- every item that one candidate stage 1 passed and another didn't, with both
  passing the same share of items;
- every other item the shipped stage 1 passes.

It held 15 `yes` items from 14 senders, and 62 `maybe` items, before the
labels were judged again. Of the items stage 1 passes, 10 are now `yes` and 10
`maybe`.

The training scripts leave out both benchmarks, from training and from
choosing checkpoints.

Items with explicit sexual words were left out. A blind second labelling of
520 validation items agreed with the first on 95% of `yes` labels (F1 0.95),
which bounds how well any model can score here.

## Training

`DATA` holds `items/*.jsonl` and `labels/*.jsonl`, which `data.py` loads for
both training scripts. Run the scripts from `backend` with `backend` on
`PYTHONPATH`, so that stage 2's script encodes conversations with the same
function stage 2 uses. Both fine-tune a base model with soft targets (`yes`
1.0, `maybe` 0.6, `no` 0).

### Stage 1

`NEGATIVES` is a CSV of typical messages, one per row, without explicit sexual
words. The script holds out every fifth message to choose a
checkpoint, and drops copies of labelled confessions from the rest. It trains
on 300,000 of them and on the train `yes` and `maybe` items, repeated ten
times. It keeps the checkpoint that catches the most validation items at a
2.4% pass rate, with `maybe` items counting a quarter as much as `yes` items.
`--serve` writes the int8 model and its tokenizer into
`stage1`:

```
python minorconfession/train_stage1.py DATA NEGATIVES STAGE1 --serve
```

Then set `_THRESHOLD` in `stage1` to the logit at which the int8 model on a
CPU passes 2.5% of typical messages without explicit sexual words.

### Stage 2

`train_stage2.py` fine-tunes roberta-base on the labels and keeps the epoch
with the best validation AP. `--serve` writes it into `stage2` as an int8 ONNX
model, with its weights split into two files under GitHub's 100 MB limit:

```
python minorconfession/train_stage2.py DATA OUT --seed 4 --serve
```

Models trained with different seeds differ a lot in which messages they get
wrong, so train twelve and choose between them on validation senders only,
scoring each with the int8 model on a CPU, as it runs in production:

1. For each model, find the highest threshold at which it catches at least as
   many confessions as the model it replaces. Count them three ways: `yes`
   items in the validation set, `yes` items among those chosen by what they
   say, and senders with a `yes` item in the 80-day sample of items that
   stage 1 passes.
2. Lower that threshold if needed until `stage2/test_init.py` passes its
   confessions, and drop the model if it then flags any of that test's
   non-confessions.
3. Of the models left, take the one that flags the fewest `no` and unlabelled
   items at its threshold, and set `_THRESHOLD` in `stage2` to it.

## Benchmarks

The terms used below:

- **Pass rate**: the share of messages stage 1 passes to stage 2.
- **Recall**: the share of labelled confessions a stage catches.
- **AP**: average precision of `yes`, a threshold-free summary.
- **Reports a day**: flags scaled to about 44,000 sent messages a day.

### Stage 1

| Measure | Value |
| --- | --- |
| Pass rate, typical messages | 2.4% |
| Pass rate, messages with explicit sexual words | 3.3% |
| Time per message, one CPU thread | 2.6 ms |
| Size, int8 | 11 MB |
| Test `yes` caught | 255 of 264 (96.6%) |
| Test `maybe` caught | 213 of 227 (93.8%) |
| Fresh `yes` caught | all 15 |
| Fresh `maybe` caught | 57 of 62 |

The fresh figures count only confessions that some candidate stage 1 passed,
so they're an upper bound. All stage 1 figures use the labels as they stood
when stage 1 was trained, before they were judged again.

The model replaced an earlier stage 1 made of regular expressions. On the test
split, the regular expressions did slightly better: passing 1.0% of messages,
they caught 254 of the 264 `yes` items, against 245 for the model. But the
test split was found with similar patterns. The fresh benchmark compared them
fairly, at the same pass rate:

| Messages only one side passes | Labelled | `yes` | `maybe` |
| --- | --- | --- | --- |
| The model, passing 1.0% | 903 | 7 | 25 |
| The regular expressions, passing 1.0% | 872 | 0 | 1 |
| The model, passing 2.5% | 2,072 | 5 | 26 |
| The regular expressions plus a word list, passing 2.5% | 2,013 | 0 | 5 |

Running the regular expressions alongside the model added 4 of the 264 test
`yes` items and nothing on the fresh benchmark, so they were dropped.
Retraining the model with the fresh labels made no measurable difference.
Larger models of the same kind, up to 8 layers and 512 wide, did no better.

### Stage 2

The model is roberta-base fine-tuned on the labels, quantized to int8
(125 MB). Every score below comes from the int8 model on a CPU, as it runs in
production. The model it replaced was a roberta-base student distilled from
two DeBERTa-v3-base teachers, trained before the labels were judged again and
shipped at a threshold of −0.27. Both are measured against the current labels,
each at its own threshold. Test senders played no part in training or in
choosing the model.

The test and validation sets exclude the live and fresh benchmarks.

| Set | `yes` items | `no` items | Model | `yes` caught | `no` flagged | AP |
| --- | --- | --- | --- | --- | --- | --- |
| Validation | 145 | 2,372 | Previous | 120 | 92 | 0.839 |
| | | | Shipped | 120 | 29 | 0.882 |
| Test | 291 | 4,280 | Previous | 229 | 154 | 0.819 |
| | | | Shipped | 238 | 81 | 0.845 |
| Live | 14 | 2,025 | Previous | 14 | 14 | 0.990 |
| | | | Shipped | 13 | 5 | 0.817 |
| Fresh, stage 1 passes | 10 | 3,772 | Previous | 5 | 28 | 0.389 |
| | | | Shipped | 4 | 13 | 0.420 |

The items chosen by what they say, from test senders, grouped by meaning:

| What the message says | Label | Items | Previous flags | Shipped flags |
| --- | --- | --- | --- | --- |
| They're 13 to 17 | `yes` | 18 | 16 | 16 |
| They turn 18 soon | `yes` | 18 | 13 | 13 |
| They're a minor | `yes` | 6 | 1 | 6 |
| They're not 18 yet | `yes` | 3 | 1 | 3 |
| A school year below the final one | `yes` | 5 | 2 | 3 |
| They already turned 18 | `no` | 32 | 13 | 2 |
| They're 18 | `no` | 47 | 4 | 4 |
| They're 19 or older, or turning 19 or older | `no` | 34 | 1 | 1 |
| 18 in another sense | `no` | 39 | 3 | 1 |
| School or exams, without a year below the final one | `no` | 59 | 2 | 2 |
| The other person's age | `no` | 9 | 2 | 3 |
| A number from 13 to 17 that isn't their age | `no` | 25 | 2 | 2 |
| An age in the past | `no` | 13 | 0 | 0 |
| "I'm younger than you" or "I'm young" | `no` | 27 | 2 | 2 |
| "Minor" or "underage" in another sense | `no` | 14 | 1 | 1 |
| "Actually 17", "lied about my age" or a birth year, in another sense | `no` | 22 | 0 | 1 |
| An age in German, French, Italian, Polish, Turkish or Russian | `no` | 12 | 0 | 0 |

End to end, on the 80-day sample of items that stage 1 passes, from held-out
senders. Held-out senders are the validation and test senders, about 30% of
all senders, so the previous model's 181 flags are about 7.5 reports a day and
the shipped model's 112 are about 4.7:

| Senders | Model | Flags | `yes` | Senders with a `yes` | `maybe` | `no` | Not read |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Test | Previous | 100 | 15 | 8 | 3 | 69 | 13 |
| | Shipped | 65 | 20 | 11 | 3 | 27 | 15 |
| Validation | Previous | 81 | 18 | 11 | 3 | 53 | 7 |
| | Shipped | 47 | 17 | 12 | 4 | 13 | 13 |

"Not read" flags have explicit sexual words in the message or its context, so
they were never labelled. Every sender with a `yes` that the previous model
flagged is also flagged by the shipped one. The count of `yes` messages leans
towards the previous model, because everything it flagged was labelled, while
other items were labelled only if a candidate ranked them highly.

The shipped model's scores sit near 4 or near −6 with little in between, so
its threshold of −4.35 changes the number of reports far less than the
previous model's did. On the fresh benchmark's stage 1 passes, −4.3 flags
about 5 messages a day and catches 4 of the 10 `yes` items, and −5.8 flags
about 20 a day and catches 6.

Retraining with a different random seed moves AP by about ±0.03, and moves
which kinds of message a model gets wrong by much more. Of twelve seeds, four
passed `stage2/test_init.py`; at their thresholds they flagged between 52 and
99 `no` or unlabelled validation items, where the previous model flagged 161.

Stage 2 takes 0.48 s per message on one CPU thread and 0.26 s on two, so the
roughly 1,100 messages a day that pass stage 1 take about 9 CPU minutes.

A model before either of these also read the four messages after the target,
so it had to wait for them. Four pairs of models were trained with and without
those messages. Without them, test AP was 0.014 lower on average, and at the
same number of flags they caught 2 to 8 fewer of the 264 test `yes` items. On
the live benchmark they did slightly better, with AP 0.03 to 0.05 higher.
Writing the conversation as JSON instead of with separator tokens did no
better: test AP was 0.017 lower for both seeds tried.
