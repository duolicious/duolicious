import argparse
from pathlib import Path

import numpy as np
import numpy.typing as npt
import psycopg
import torch
import torch.nn.functional as F
from torch import nn

MODEL = (
    Path(__file__).parent.parent
    / 'serviceshared' / 'matching' / 'answer_vector.npz')

DIMENSIONS = 64
QUANTUM = 2 ** -16

MIN_ANSWERS = 5
HELD_OUT = 0.1

STEPS = 33_200
BATCH = 1024
LEARNING_RATE = 1e-3
WEIGHT_DECAY = 1e-4
SQUARED_ERROR_WEIGHT = 0.05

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


def load(dsn: str) -> tuple[npt.NDArray[np.int16], npt.NDArray[np.int8]]:
    with psycopg.connect(dsn) as conn:
        conn.read_only = True

        question_id = np.array(
            [id for id, in conn.execute(Q_QUESTIONS)], np.int16)

        people = []
        with conn.cursor(name='answers', binary=True) as cur:
            cur.execute(Q_ANSWERS, dict(min_answers=MIN_ANSWERS))
            for signed_question_ids, in cur:
                signed = np.array(signed_question_ids, np.int16)
                person = np.zeros(len(question_id), np.int8)
                person[np.searchsorted(question_id, abs(signed))] = np.sign(
                    signed)
                people.append(person)

    return question_id, np.stack(people)


class Net(nn.Module):
    def __init__(self, mean_answer: torch.Tensor) -> None:
        super().__init__()
        self.register_buffer('mean_answer', mean_answer)
        self.weight = nn.Parameter(
            torch.randn(len(mean_answer), DIMENSIONS) * 0.05)
        self.bias = nn.Parameter(torch.zeros(DIMENSIONS))
        self.log_scale = nn.Parameter(torch.zeros(()))

    def forward(self, answers: torch.Tensor) -> torch.Tensor:
        centred = (answers - self.mean_answer) * (answers != 0)
        total = F.normalize(centred @ self.weight, dim=1)
        return F.normalize(total + self.bias, dim=1)


class Answerers:
    def __init__(self, answers: torch.Tensor, answer: int) -> None:
        question, self.person = torch.nonzero(
            (answers == answer).T, as_tuple=True)
        self.count = torch.bincount(question, minlength=answers.shape[1])
        self.start = self.count.cumsum(0) - self.count

    def sample(self, question: torch.Tensor) -> torch.Tensor:
        count = self.count[question]
        nth = (torch.rand(len(question), device=question.device) * count).long()
        return self.person[
            self.start[question] + torch.minimum(nth, count - 1)]


def loss(
    net: Net,
    answers: torch.Tensor,
    question: torch.Tensor,
    yes_person: torch.Tensor,
    no_person: torch.Tensor,
) -> torch.Tensor:
    row = torch.arange(len(question), device=question.device)
    yes_rest = answers[yes_person].float()
    no_rest = answers[no_person].float()
    yes_one = torch.zeros_like(yes_rest)
    no_one = torch.zeros_like(no_rest)
    yes_rest[row, question] = 0
    no_rest[row, question] = 0
    yes_one[row, question] = 1
    no_one[row, question] = -1

    yes_one, no_one, yes_rest, no_rest = net(
        torch.cat([yes_one, no_one, yes_rest, no_rest])).chunk(4)

    own = torch.cat([
        (yes_one * yes_rest).sum(1), (no_one * no_rest).sum(1)])
    other = torch.cat([
        (yes_one * no_rest).sum(1), (no_one * yes_rest).sum(1)])

    scale = net.log_scale.exp()
    wrong_sign = F.relu(-own) ** 2 + F.relu(other) ** 2
    squared_error = (scale * own - 1) ** 2 + (scale * other + 1) ** 2

    return (wrong_sign + SQUARED_ERROR_WEIGHT * squared_error).mean() / 2


def fit(answers: torch.Tensor) -> Net:
    mean_answer = (
        answers.sum(0) / (answers != 0).sum(0).clamp(min=1)).float()
    net = Net(mean_answer).to(answers.device)

    yes, no = Answerers(answers, 1), Answerers(answers, -1)
    questions = torch.nonzero((yes.count > 0) & (no.count > 0)).squeeze(1)

    optimizer = torch.optim.AdamW(
        net.parameters(), lr=LEARNING_RATE, weight_decay=WEIGHT_DECAY)
    schedule = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, LEARNING_RATE, total_steps=STEPS, pct_start=0.05)

    for step in range(1, STEPS + 1):
        question = questions[
            torch.randint(len(questions), (BATCH,), device=answers.device)]
        batch_loss = loss(
            net, answers, question, yes.sample(question), no.sample(question))
        optimizer.zero_grad()
        batch_loss.backward()
        optimizer.step()
        schedule.step()
        if step % 2000 == 0:
            print(
                f'step {step} of {STEPS}: '
                f'loss {batch_loss.item():.4f}, '
                f'scale {net.log_scale.exp().item():.2f}',
                flush=True)

    return net


@torch.no_grad()
def same_person(net: Net, answers: torch.Tensor) -> float:
    shuffled = torch.where(
        answers != 0, torch.rand(answers.shape, device=answers.device), 2.0
    ).argsort(1).argsort(1)
    half = (answers != 0).sum(1, keepdim=True) // 2
    first = net(answers * (shuffled < half))
    second = net(answers * ((shuffled >= half) & (shuffled < 2 * half)))
    similarity = first @ second.T
    own = similarity.diagonal()[:, None]
    return ((similarity < own).sum() / (len(own) * (len(own) - 1))).item()


def export(net: Net, question_id: npt.NDArray[np.int16]) -> None:
    weight = net.weight.detach().cpu().double().numpy()
    mean_answer = net.mean_answer.cpu().double().numpy()[:, None]
    np.savez(
        MODEL,
        question_id=question_id,
        given_yes=np.rint(
            (1 - mean_answer) * weight / QUANTUM).astype(np.int32),
        given_no=np.rint(
            (-1 - mean_answer) * weight / QUANTUM).astype(np.int32),
        bias=net.bias.detach().cpu().double().numpy(),
        quantum=np.float64(QUANTUM))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        '--dsn',
        default='postgresql://postgres:password@localhost:5432/duo_api')
    args = parser.parse_args()

    torch.manual_seed(0)
    question_id, people = load(args.dsn)
    held_out = np.random.default_rng(0).random(len(people)) < HELD_OUT
    print(f'{len(people)} people, {held_out.sum()} of them held out')

    net = fit(torch.from_numpy(people[~held_out]).cuda())
    score = same_person(net, torch.from_numpy(people[held_out]).cuda())
    print(f'Same person: {score:.3f}')

    export(net, question_id)
    print('wrote', MODEL)


if __name__ == '__main__':
    main()
