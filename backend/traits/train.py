import argparse
import csv
from pathlib import Path

import numpy as np
import numpy.typing as npt
import psycopg

GRADES = Path(__file__).parent / 'grades.csv'
MATCHING = Path(__file__).parent.parent / 'serviceshared' / 'matching'
ANSWER_VECTOR_MODEL = MATCHING / 'answer_vector.npz'
MODEL = MATCHING / 'traits.npz'

# These match serviceshared/matching/traits.py and answer_count_weight in
# serviceshared/matching/answervector.py.
MIN_ANSWERS = 50
FULL_WEIGHT_ANSWERS = 250

MIN_TRAINING_ANSWERS = 100
MIN_SHORTENED_ANSWERS = 10
HELD_OUT = 0.1
RIDGE = 30.0

# How much of a person's tendency to say yes is taken out of their answers.
YES_SAYING = 0.5

# The amount of evidence for a trait which moves a person half way from
# average to what the evidence says.
PRIOR_EVIDENCE = 6.0

Q_QUESTIONS = """
SELECT id FROM question ORDER BY id
"""

Q_ANSWERS = """
SELECT
    array_agg(CASE WHEN answer THEN question_id ELSE -question_id END)
FROM
    answer
WHERE
    answer IS NOT NULL
GROUP BY
    person_id
HAVING
    count(*) >= %(min_answers)s
ORDER BY
    person_id
"""

Answers = npt.NDArray[np.int8]
Floats = npt.NDArray[np.float32]


def load(dsn: str) -> tuple[npt.NDArray[np.int64], Answers]:
    with psycopg.connect(dsn) as conn:
        conn.read_only = True

        question_id = np.array(
            [id for id, in conn.execute(Q_QUESTIONS)], np.int64)

        people = []
        with conn.cursor(name='answers', binary=True) as cur:
            cur.itersize = 5000
            cur.execute(Q_ANSWERS, dict(min_answers=MIN_ANSWERS))
            for signed_question_ids, in cur:
                signed = np.array(signed_question_ids, np.int64)
                person = np.zeros(len(question_id), np.int8)
                person[np.searchsorted(question_id, abs(signed))] = np.sign(
                    signed)
                people.append(person)

    return question_id, np.stack(people)


def load_grades(
    question_id: npt.NDArray[np.int64],
) -> tuple[npt.NDArray[np.int64], Floats]:
    with open(GRADES) as f:
        rows = [
            (int(row['trait_id']), int(row['question_id']), float(row['weight']))
            for row in csv.DictReader(f)]

    trait_id = np.unique([trait for trait, _, _ in rows])
    grades = np.zeros((len(trait_id), len(question_id)), np.float32)
    for trait, question, weight in rows:
        grades[
            np.searchsorted(trait_id, trait),
            np.searchsorted(question_id, question)] = weight
    return trait_id, grades


def answer_vectors(
    question_id: npt.NDArray[np.int64],
    answers: Answers,
) -> Floats:
    """`person.answer_vector`, as serviceshared/matching/answervector.py
    computes it, for many people at once."""
    with np.load(ANSWER_VECTOR_MODEL) as model:
        column = np.searchsorted(question_id, model['question_id'])
        answered = answers[:, column]
        total = model['quantum'] * (
            (answered > 0).astype(np.float32)
            @ model['given_yes'].astype(np.float32)
            + (answered < 0).astype(np.float32)
            @ model['given_no'].astype(np.float32))
        vector = (
            total / np.linalg.norm(total, axis=1, keepdims=True)
            + model['bias'])

    loglog = np.log1p(np.log1p(np.count_nonzero(answers, axis=1)))
    count_weight = np.clip(
        loglog / np.log1p(np.log1p(FULL_WEIGHT_ANSWERS)), 0, 1)
    vector *= (count_weight / np.linalg.norm(vector, axis=1))[:, None]
    return vector.astype(np.float32)


def shorten(rng: np.random.Generator, answers: Answers) -> Answers:
    counts = np.count_nonzero(answers, axis=1)
    kept = np.exp(rng.uniform(np.log(MIN_SHORTENED_ANSWERS), np.log(counts)))
    keep = rng.random(answers.shape, np.float32) < (kept / counts)[:, None]
    return np.where(keep, answers, 0).astype(np.int8)


class Evidence:
    """Scores people on each trait straight from their graded answers."""

    def __init__(self, answers: Answers, grades: Floats) -> None:
        answered = np.maximum(np.count_nonzero(answers, axis=0), 1)
        self.mean = (answers.sum(0) / answered).astype(np.float32)
        self.sd = np.sqrt(np.maximum(1 - self.mean ** 2, 0.02))
        self.grades = grades

    def __call__(self, answers: Answers) -> tuple[Floats, Floats]:
        answered = (answers != 0).astype(np.float32)
        surprise = (answers - self.mean) / self.sd * answered
        yes_saying = surprise.sum(1) / np.maximum(answered.sum(1), 1)
        surprise -= YES_SAYING * yes_saying[:, None] * answered

        amount = answered @ np.abs(self.grades).T
        return surprise @ self.grades.T / (amount + PRIOR_EVIDENCE), amount


def fit(vectors: Floats, scores: Floats, amounts: Floats) -> Floats:
    weights = []
    for score, amount in zip(scores.T, amounts.T):
        weighted = vectors * (amount / (amount + 20))[:, None]
        weights.append(np.linalg.solve(
            weighted.T @ vectors + RIDGE * np.eye(vectors.shape[1]),
            weighted.T @ score))
    return np.array(weights, np.float32)


def held_out_correlations(
    rng: np.random.Generator,
    question_id: npt.NDArray[np.int64],
    answers: Answers,
    evidence: Evidence,
    weights: Floats,
) -> list[float]:
    """How well one half of a person's answers predicts the evidence for each
    trait in their other half."""
    half = rng.random(answers.shape, np.float32) < 0.5
    predicted = answer_vectors(
        question_id, np.where(half, answers, 0)) @ weights.T
    scores, amounts = evidence(np.where(half, 0, answers))
    return [
        float(np.corrcoef(x[amount > 5], y[amount > 5])[0, 1])
        for x, y, amount in zip(predicted.T, scores.T, amounts.T)]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--dsn', required=True)
    parser.add_argument('--seed', type=int, default=0)
    args = parser.parse_args()

    rng = np.random.default_rng(args.seed)

    question_id, answers = load(args.dsn)
    trait_id, grades = load_grades(question_id)
    evidence = Evidence(answers, grades)

    people = rng.permutation(np.flatnonzero(
        np.count_nonzero(answers, axis=1) >= MIN_TRAINING_ANSWERS))
    held_out, training = np.split(people, [int(HELD_OUT * len(people))])

    full = answers[training]
    scores, amounts = evidence(full)
    weights = fit(
        np.concatenate([
            answer_vectors(question_id, full),
            answer_vectors(question_id, shorten(rng, full)),
        ]),
        np.concatenate([scores, scores]),
        np.concatenate([amounts, amounts]))

    correlations = held_out_correlations(
        rng, question_id, answers[held_out], evidence, weights)
    for id, correlation in zip(trait_id, correlations):
        print(f'trait {id}: {correlation:.2f}')
    print(f'median: {np.median(correlations):.2f}')

    percentile = np.quantile(
        answer_vectors(question_id, answers) @ weights.T,
        np.linspace(0, 1, 101),
        axis=0).T

    np.savez_compressed(
        MODEL,
        trait_id=trait_id.astype(np.int16),
        weight=weights,
        percentile=percentile.astype(np.float32))


if __name__ == '__main__':
    main()
