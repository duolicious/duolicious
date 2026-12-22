# Answer-vector match model

Trains the model behind `serviceshared/matching/answervector.py`, which turns
a person's yes/no answers into `person.answer_vector`. The higher the dot
product of two people's vectors, the better the match. This is a training
pipeline, not a service: a developer runs it by hand against a copy of the
production database.

## How it works

Each question has a learned vector of 64 numbers and an average answer, where
yes is +1 and no is −1. A person's vector is the sum, over the questions they
answered, of their answer minus the average answer, times the question's
vector. The sum is scaled to length 1, a learned bias is added, and the result
is scaled to length 1 again. Serving then multiplies it by a weight that grows
with the number of answers.

Each training example is a random question, a random person who said yes to it
and a random person who said no. Each of them is split into two parts: that one
answer, and all their other answers. The model learns to give two parts of the
same person a positive dot product, and parts of different people a negative
one.

## Training

Training needs a CUDA GPU with 8 GB of memory, and takes about five minutes on an
RTX 3070. From `backend/`:

```sh
pip install -r answervector/requirements.txt
python answervector/train.py --dsn postgresql://postgres:password@localhost:5432/duo_api
```

The script only reads from the database. It overwrites
`serviceshared/matching/answer_vector.npz`.

It leaves out a random tenth of people from training, and prints how often one
half of such a person's answers matches their other half better than it matches
half of another such person's answers. Guessing scores 0.5. The last run scored
0.834.

## Deploying a retrained model

**Don't deploy a new `answer_vector.npz` on its own.** Everyone's
`person.answer_vector_sum` was added up with the old weights, and later answers
only adjust it, so sums from two sets of weights would mix. Vectors from
different training runs can't be compared with each other either.

Store the new model's sums and vectors in new columns, build them for everyone,
and only then switch matching over to them. #2136, #2137 and #2140 did this for
the first model.

Retrain the [traits model](../traits/README.md) on the new vectors as well.
