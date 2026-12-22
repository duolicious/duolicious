# Traits model

Trains the model behind `serviceshared/matching/traits.py`, which turns
`person.answer_vector` into the 46 percentiles on the "Personality" tab of the
in-depth screen, and a club's average vector into the "Personality lean" on its
page. This is a training pipeline, not a service: a developer runs it by hand
against a copy of the production database.

## How it works

`grades.csv` says which questions bear on each trait. A positive weight means
"yes" points to the trait's high end, which is `trait.max_label` for the
two-sided traits. Two Claude Opus 5.6 agents graded every question
independently by the rules in `RUBRIC.md`. The weights are their averages,
without the few questions they gave opposite signs.

The script scores people on each trait from their graded answers. Each answer
counts by how unusual it is, so agreeing with something nearly everyone agrees
with means little. It then fits a linear map from the answer vector to those
scores. The map also draws on related answers, so it predicts how someone
answers a trait's other questions better than their graded answers do by
themselves.

Finally it stores where every 1% of people with at least 50 answers fall, so
scores are shown as percentiles. People with fewer answers get no scores: with
50 answers, about one in six clearly high or low traits lands on the wrong side
of the middle, and it gets worse quickly below that.

## Training

Training takes about a minute and doesn't need a GPU. From `backend/`:

```sh
pip install numpy 'psycopg[binary]'
python traits/train.py --dsn postgresql://postgres:password@localhost:5432/duo_api
```

The script only reads from the database. It overwrites
`serviceshared/matching/traits.npz`.

It leaves out a random tenth of people from training. For each trait it prints
the correlation between what the model predicts from one half of such a
person's answers and the graded answers in their other half. The last run's
median was 0.48.

Retrain it whenever `answer_vector.npz` changes: its weights only fit the
answer vectors it was trained on.
