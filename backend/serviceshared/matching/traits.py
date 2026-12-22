import os
from dataclasses import dataclass
from functools import lru_cache

import numpy
from pgvector import Vector

from serviceshared.matching.answervector import FloatArray, IntArray

MIN_ANSWERS = 50

ARTIFACT = os.path.join(os.path.dirname(__file__), 'traits.npz')


@dataclass(frozen=True)
class _Weights:
    trait_id: IntArray
    weight: FloatArray
    percentile: FloatArray


@lru_cache(maxsize=1)
def _weights() -> _Weights:
    with numpy.load(ARTIFACT, allow_pickle=False) as artifact:
        return _Weights(
            trait_id=artifact['trait_id'].astype(numpy.int64),
            weight=artifact['weight'].astype(numpy.float64),
            percentile=artifact['percentile'].astype(numpy.float64),
        )


def trait_percentiles(
    answer_vector: Vector,
    count_answers: int,
) -> dict[int, int]:
    """Each trait's percentile among people with at least `MIN_ANSWERS`
    answers, by trait id. Empty for anyone with fewer answers than that."""
    if count_answers < MIN_ANSWERS:
        return {}

    weights = _weights()
    scores = weights.weight @ answer_vector.to_numpy()
    return {
        int(trait_id): round(float(
            numpy.interp(score, percentile, numpy.arange(101))))
        for trait_id, score, percentile
        in zip(weights.trait_id, scores, weights.percentile)}
