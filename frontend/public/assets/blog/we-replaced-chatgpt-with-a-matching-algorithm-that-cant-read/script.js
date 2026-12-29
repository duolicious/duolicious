const PAGE = 'https://duolicious.app/blog/we-replaced-chatgpt-with-a-matching-algorithm-that-cant-read/';
const MODEL = '/assets/blog/we-replaced-chatgpt-with-a-matching-algorithm-that-cant-read/model.json';
const LEARNING = '/assets/blog/we-replaced-chatgpt-with-a-matching-algorithm-that-cant-read/learning.json';

const MATCH_QUESTIONS = [36, 1515, 16, 169, 1915, 18, 962, 460, 1941, 33, 1254, 719];

const PEOPLE = [
  ['Dracula', 'Night owl. Owns property.', 'NNYYYNNYNNNY'],
  ['Joan of Arc', 'Hears voices. Owns a sword.', 'YYYYNNNNYYNN'],
  ['Sherlock Holmes', 'Will know if you’re lying.', 'NNYNNYNNYNNY'],
  ['Frankenstein’s monster', 'Vegetarian. Dad issues.', 'YYYNNNYYYYNN'],
  ['Medusa', 'Hates being stared at.', 'NNNYNNNYYYNY'],
  ['Don Quixote', 'Not a fan of wind power.', 'YYNYNNNYYNYY'],
  ['Ebenezer Scrooge', 'Good with money. Sleeps badly.', 'NYNYNNNNNNNN'],
  ['Cleopatra', 'Has her own navy.', 'YNNYYYYYNNNY'],
  ['Hamlet', 'Lives with his mom.', 'YNNYNNNYNNYN'],
  ['Elizabeth Bennet', 'Unimpressed by your first message.', 'YYNNYNYNNYNN'],
  ['Lady Macbeth', 'Ambitious. Washes her hands a lot.', 'NNNNYNNYNNNY'],
  ['Robin Hood', 'Strong views on tax.', 'YYYNYYYYYYNN'],
].map(([name, about, answers]) => ({
  name,
  about,
  answers: MATCH_QUESTIONS.map((id, i) => ({ id, yes: answers[i] === 'Y' })),
}));

const GROUPS = {
  9: ['People who hate boring hair', 'People who don’t mind boring hair'],
  16: ['People who lift', 'People who don’t lift'],
  18: ['People who’ve smoked weed', 'People who’ve never smoked weed'],
  36: ['People who pray', 'People who don’t pray'],
  53: ['Weebs', 'Non-weebs'],
  87: ['Virgins', 'Non-virgins'],
  169: ['People who believe in ghosts', 'People who don’t believe in ghosts'],
  228: ['People who live with their parents', 'People who don’t live with their parents'],
  1414: ['People who make their bed', 'People who don’t make their bed'],
};

const ROUNDS = 8;

const QUIZ = [
  [9, 1144, 44, 17], [9, 1352, 63, 36], [9, 1715, 50, 25],
  [16, 865, 50, 30], [16, 903, 76, 59], [16, 950, 74, 57], [16, 1223, 84, 68], [16, 1147, 33, 49], [16, 2003, 35, 55],
  [18, 715, 48, 29], [18, 797, 72, 53], [18, 1054, 54, 37],
  [36, 31, 29, 13], [36, 97, 56, 40], [36, 189, 37, 20], [36, 500, 77, 55], [36, 658, 37, 54], [36, 680, 59, 43],
  [53, 1, 67, 51], [53, 57, 44, 32], [53, 261, 65, 55], [53, 330, 72, 62],
  [87, 552, 13, 32], [87, 714, 70, 41], [87, 961, 86, 58], [87, 1008, 59, 76],
  [169, 136, 34, 16], [169, 366, 49, 34], [169, 767, 64, 46], [169, 844, 39, 26], [169, 873, 46, 30],
  [1414, 3, 54, 32],
  [228, 297, 65, 52], [228, 440, 54, 42], [228, 621, 68, 80], [228, 716, 71, 58],
].map(([group, id, ...percentages]) => ({ group, id, percentages }));

const TYPES = [
  [53, 'Weebs'],
  [87, 'Virgins'],
  [16, 'Gym-goers'],
  [36, 'People who pray'],
  [18, 'Weed smokers'],
  [1254, 'D&D players'],
  [1915, 'Party people'],
  [1515, 'Morning people'],
  [169, 'Ghost believers'],
  [228, 'People who live with their parents'],
];

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const add = (a, b) => a.map((x, i) => x + b[i]);
const scale = (a, k) => a.map((x) => x * k);
const unit = (a) => scale(a, 1 / Math.sqrt(dot(a, a)));

const degreesApart = (a, b) => Math.acos(Math.min(1, dot(unit(a), unit(b)))) * 180 / Math.PI;

const loglog = (x) => Math.log(Math.log(x + 1) + 1);

const createAlgorithm = ({ arrows, step, correction, questions }) => {
  const size = correction.length;
  const numbers = new Int16Array(
    Uint8Array.from(atob(arrows), (c) => c.charCodeAt(0)).buffer);
  const bank = questions.map(([text, yes], i) => ({
    id: i + 1,
    text,
    yes,
    arrow: Array.from(numbers.subarray(i * size, (i + 1) * size), (n) => n * step),
  }));

  const question = (id) => bank[id - 1];

  const stepFor = ({ id, yes }) => scale(
    question(id).arrow,
    yes ? 2 * (1 - question(id).yes) : -2 * question(id).yes);

  const direction = (answers) => unit(
    add(unit(answers.map(stepFor).reduce(add)), correction));

  const vector = (answers) => scale(
    direction(answers),
    Math.min(1, loglog(answers.length) / loglog(250)));

  const match = (answers, otherAnswers) => {
    if (!answers.length || !otherAnswers.length) {
      return 50;
    }
    const d = dot(vector(answers), vector(otherAnswers));
    const similarity = d < 0
      ? Math.min(0.64 * d, Math.tanh(0.23 + 1.39 * d))
      : Math.min(3.37 * d, Math.tanh(0.14 + 2.76 * d));
    return Math.min(99, Math.max(0, 50 * (1 + similarity)));
  };

  const goTogether = (id, otherId) => dot(
    unit(question(id).arrow), unit(question(otherId).arrow));

  return { bank, question, stepFor, direction, match, goTogether };
};

const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const svg = (tag, attributes, ...children) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([k, v]) => node.setAttribute(k, v));
  node.append(...children);
  return node;
};

const arrow = ([x1, y1], [x2, y2], color, thickness, ...children) => {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const [left, right] = [-2.6, 2.6].map((turn) => {
    const size = Math.min(4 + 3 * thickness, length / 2);
    return `${x2 + size * Math.cos(angle + turn)} ${y2 + size * Math.sin(angle + turn)}`;
  });
  return svg('path', {
    d: `M ${x1} ${y1} L ${x2} ${y2} M ${left} L ${x2} ${y2} L ${right}`,
    fill: 'none',
    stroke: color,
    'stroke-width': thickness,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  }, ...children);
};

const share = async (button, text) => {
  const message = `${text} ${PAGE}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    await navigator.share({ text: message }).catch(() => {});
    return;
  }
  try {
    await navigator.clipboard.writeText(message);
  } catch {
    prompt('Copy this:', message);
    return;
  }
  button.textContent = 'Copied!';
  setTimeout(() => { button.textContent = 'Share'; }, 2000);
};

const reorder = (list, rows) => {
  const before = rows.map((row) => row.getBoundingClientRect().top);
  rows.flatMap((row) => row.getAnimations()).forEach((animation) => animation.cancel());
  list.append(...rows);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }
  rows.forEach((row, i) => {
    const moved = before[i] - row.getBoundingClientRect().top;
    row.animate(
      [{ transform: `translateY(${moved}px)` }, { transform: 'none' }],
      { duration: 500, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
  });
};

const startMatches = (algorithm, onAnswer) => {
  const root = document.getElementById('matches');
  const $ = (selector) => root.querySelector(selector);

  let given = [];

  const rows = PEOPLE.map((person) => {
    const percentage = el('b', {});
    const common = el('small', {});
    const row = el('li', {}, el('details', {},
      el('summary', {},
        el('span', {}, person.name, el('small', {}, person.about)),
        el('span', {}, percentage, common)),
      el('ul', {}, ...person.answers.map(({ id, yes }) =>
        el('li', {}, algorithm.question(id).text, ' ', el('b', {}, yes ? 'Yes' : 'No'))))));
    return { person, percentage, common, row };
  });

  const update = () => {
    const yours = given.filter(({ yes }) => yes !== null);
    const ranked = rows
      .map((r) => ({ ...r, match: algorithm.match(yours, r.person.answers) }))
      .sort((a, b) => b.match - a.match);

    ranked.forEach(({ person, percentage, common, match }) => {
      const inCommon = person.answers.filter(({ id, yes }) =>
        yours.some((answer) => answer.id === id && answer.yes === yes)).length;
      percentage.textContent = `${Math.round(match)}%`;
      common.textContent = `${inCommon} in common`;
    });
    reorder($('.people'), ranked.map(({ row }) => row));
    ranked.forEach(({ row, match }) => row.style.setProperty('--match', `${match}%`));

    const isDone = given.length === MATCH_QUESTIONS.length;
    $('.asking').hidden = isDone;
    $('.result').hidden = !isDone;
    $('.ranking').hidden = !yours.length;
    $('.skipped').hidden = yours.length > 0;
    if (!isDone) {
      $('.progress').textContent = `Question ${given.length + 1} of ${MATCH_QUESTIONS.length}`;
      $('.question').textContent = algorithm.question(MATCH_QUESTIONS[given.length]).text;
      $('.sees').textContent = `The algorithm sees: yes or no to #${MATCH_QUESTIONS[given.length]}`;
    }

    const [best] = ranked;
    const worst = ranked[ranked.length - 1];
    $('.best').textContent = `${best.person.name}, ${Math.round(best.match)}%`;
    $('.worst').textContent = `${worst.person.name}, ${Math.round(worst.match)}%`;
    $('.share').onclick = ({ currentTarget }) => share(
      currentTarget,
      `My best match is ${best.person.name} (${Math.round(best.match)}%) and my worst is ${worst.person.name} (${Math.round(worst.match)}%), according to a dating algorithm that can’t read.`);

    onAnswer({ name: 'You', answers: yours }, best.person);
  };

  const answer = (yes) => {
    given = [...given, { id: MATCH_QUESTIONS[given.length], yes }];
    update();
    if (given.length === MATCH_QUESTIONS.length) {
      $('.result').focus({ preventScroll: true });
    }
  };

  $('.no').onclick = () => answer(false);
  $('.yes').onclick = () => answer(true);
  $('.skip').onclick = () => answer(null);
  $('.again').onclick = () => {
    given = [];
    update();
    $('.no').focus({ preventScroll: true });
  };

  $('.people').append(...rows.map(({ row }) => row));
  update();
};

const startQuiz = (algorithm) => {
  const root = document.getElementById('quiz');
  const $ = (selector) => root.querySelector(selector);
  const buttons = [...root.querySelectorAll('.groups button')];

  let deck = [];
  let round = 0;
  let score = 0;

  const ask = () => {
    const { id, options } = deck[round];
    $('.progress').textContent = `Question ${round + 1} of ${ROUNDS}`;
    $('.question').textContent = algorithm.question(id).text;
    $('.outcome').textContent = '';
    $('.next').textContent = round + 1 === ROUNDS ? 'See your score' : 'Next';
    $('.next').style.visibility = 'hidden';
    buttons.forEach((button, i) => {
      button.replaceChildren(
        el('span', {}, options[i].name),
        el('b', {}, `${options[i].percentage}%`),
        el('small', {}),
        el('small', {}, 'said yes'));
      button.className = '';
      button.disabled = false;
    });
  };

  const guess = (yours) => {
    const { options } = deck[round];
    const right = options[0].percentage > options[1].percentage ? 0 : 1;
    score += yours === right;
    buttons.forEach((button, i) => {
      button.disabled = true;
      button.className = i === right ? 'right' : 'wrong';
      button.style.setProperty('--yes', `${options[i].percentage}%`);
    });
    buttons[yours].querySelector('small').textContent = 'Your guess';
    $('.outcome').textContent = yours === right ? 'You got it!' : 'Nope!';
    $('.next').style.visibility = '';
    $('.next').focus({ preventScroll: true });
  };

  const showResult = () => {
    $('.asking').hidden = true;
    $('.result').hidden = false;
    $('.score').textContent = `You got ${score} out of ${ROUNDS}`;
    $('.share').onclick = ({ currentTarget }) => share(
      currentTarget,
      `I got ${score} out of ${ROUNDS} guessing what weebs, virgins and people who believe in ghosts say yes to.`);
    $('.result').focus({ preventScroll: true });
  };

  const start = () => {
    deck = QUIZ
      .map(({ group, id, percentages }) => ({
        id,
        order: Math.random(),
        options: GROUPS[group]
          .map((name, i) => ({ name, percentage: percentages[i], order: Math.random() }))
          .sort((a, b) => a.order - b.order),
      }))
      .sort((a, b) => a.order - b.order)
      .slice(0, ROUNDS);
    round = score = 0;
    $('.asking').hidden = false;
    $('.result').hidden = true;
    ask();
  };

  buttons.forEach((button, i) => { button.onclick = () => guess(i); });
  $('.next').onclick = () => {
    round += 1;
    if (round === ROUNDS) {
      showResult();
    } else {
      ask();
      buttons[0].focus({ preventScroll: true });
    }
  };
  $('.again').onclick = () => {
    start();
    buttons[0].focus({ preventScroll: true });
  };

  start();
};

const drawPairs = (selector, pairs) => {
  document.querySelector(`${selector} svg`).replaceChildren(
    ...pairs.flatMap(([[name, a], [otherName, b]], i) => {
      const [x, y] = [66, 62 + 90 * i];
      const degrees = degreesApart(a, b);
      const angle = degrees * Math.PI / 180;
      const label = (dy, color, text) => svg('text', { x: 143, y: y + dy, fill: color }, text);
      return [
        arrow([x, y], [x + 56, y], '#70f', 3),
        arrow([x, y], [x + 56 * Math.cos(angle), y - 56 * Math.sin(angle)], '#000', 3),
        label(-34, '#70f', name),
        label(-14, '#000', otherName),
        label(6, '#666', `${Math.round(degrees)}° apart`),
      ];
    }));
};

const drawArrows = (algorithm) => {
  const pair = (id) => [algorithm.question(id).text, algorithm.question(id).arrow];
  drawPairs('#arrows', [[53, 816], [53, 36], [87, 114]].map((ids) => ids.map(pair)));
};

const drawRound = (algorithm, id, people) => {
  const question = [algorithm.question(id).text, algorithm.direction([{ id, yes: true }])];
  drawPairs('#round', people.map(({ name, answers }) => [
    question,
    [name, algorithm.direction(answers.filter((answer) => answer.id !== id))],
  ]));
};

const drawSizes = (algorithm) => {
  document.querySelector('#sizes svg').replaceChildren(
    ...[807, 87].flatMap((id, i) => {
      const { text, yes } = algorithm.question(id);
      const y = 62 + 100 * i;
      const label = (x, dy, attributes, content) => svg(
        'text', { x, y: y + dy, 'text-anchor': 'middle', ...attributes }, content);
      const side = (answer, direction, color, percentage) => {
        const step = algorithm.stepFor({ id, yes: answer });
        const length = 95 * Math.sqrt(dot(step, step));
        return [
          arrow([200, y], [200 + direction * length, y], color, 3),
          label(200 + direction * 95, 28, { fill: color },
            `${answer ? 'Yes' : 'No'} (${Math.round(percentage * 100)}% of people)`),
        ];
      };
      return [
        label(200, -30, {}, text),
        ...side(false, -1, '#000', 1 - yes),
        ...side(true, 1, '#70f', yes),
        svg('circle', { cx: 200, cy: y, r: 2 }),
      ];
    }));
};

const drawFan = (selector, name, others) => {
  const [x, y, radius, spacing] = [50, 165, 115, 25];
  const point = (degrees, distance) => [
    x + distance * Math.sin(degrees * Math.PI / 180),
    y - distance * Math.cos(degrees * Math.PI / 180),
  ];
  const top = y - spacing * (others.length - 1) / 2;

  document.querySelector(`${selector} svg`).replaceChildren(
    svg('path', {
      d: `M ${point(0, radius)} A ${radius} ${radius} 0 0 1 ${point(180, radius)}`,
      fill: 'none',
      stroke: '#ddd',
    }),
    ...others.flatMap(({ name: otherName, note, degrees }, i) => [
      svg('polyline', {
        points: [point(degrees, radius + 4), [195, top + i * spacing], [203, top + i * spacing]].join(' '),
        fill: 'none',
        stroke: '#ccc',
      }),
      arrow([x, y], point(degrees, radius), '#000', 1.5),
      svg('text', { x: 208, y: top + i * spacing + 4 },
        otherName, ' ', svg('tspan', { fill: '#70f' }, note)),
    ]),
    arrow([x, y], point(0, radius), '#70f', 4),
    svg('text', { x, y: 34, 'text-anchor': 'middle', fill: '#70f' }, name));
};

const drawAngles = (algorithm, you, others) => {
  drawFan('#angles', you.name, others
    .map(({ name, answers }) => ({
      name,
      note: `${Math.round(algorithm.match(you.answers, answers))}%`,
      degrees: degreesApart(algorithm.direction(you.answers), algorithm.direction(answers)),
    }))
    .sort((a, b) => a.degrees - b.degrees));

  document.querySelector('#angles figcaption').textContent =
    `Everybody from the top of the page, by their angle from ${you.name === 'You' ? 'you' : you.name}`;
};

const createPlayer = (root, duration) => {
  const $ = (selector) => root.querySelector(selector);
  const slider = $('input');
  const play = $('button');

  let draw = () => {};
  let position = 0;
  let playing = 0;

  const show = (to) => {
    position = to;
    slider.value = to;
    draw(to);
    slider.setAttribute('aria-valuetext', $('figcaption').textContent);
  };

  const stop = () => {
    cancelAnimationFrame(playing);
    playing = 0;
    slider.step = 1;
    play.textContent = 'Play';
  };

  const run = () => {
    const last = Number(slider.max);
    const from = position === last ? 0 : position;
    const began = performance.now();
    const tick = (now) => {
      show(Math.min(last, from + Math.max(0, now - began) / duration));
      playing = requestAnimationFrame(tick);
      if (position === last) {
        stop();
      }
    };
    slider.step = 'any';
    play.textContent = 'Pause';
    playing = requestAnimationFrame(tick);
  };

  slider.oninput = () => { stop(); show(Number(slider.value)); };
  play.onclick = () => (playing ? stop() : run());

  return (last, at, newDraw) => {
    stop();
    slider.max = last;
    draw = newDraw;
    show(at);
  };
};

const startLearning = ({ name, others, frames }) => {
  const root = document.getElementById('learning');

  createPlayer(root, 40)(frames.length - 1, 0, (position) => {
    const { rounds, degrees } = frames[Math.floor(position)];
    drawFan('#learning', name, others.map(
      (otherName, i) => ({ name: otherName, note: '', degrees: degrees[i] })));
    root.querySelector('figcaption').textContent = rounds
      ? `After ${rounds.toLocaleString('en-US')} rounds`
      : 'Before the first round';
  });
};

const partOf = (path, position) => {
  const done = Math.floor(position);
  if (done === path.length - 1) {
    return path;
  }
  const moved = 1 - (1 - Math.min(1, 2 * (position - done))) ** 3;
  return [
    ...path.slice(0, done + 1),
    add(scale(path[done], 1 - moved), scale(path[done + 1], moved)),
  ];
};

const drawSteps = (algorithm, load, a, b) => {
  const [directionA, directionB] = [a, b].map(({ answers }) => algorithm.direction(answers));
  const up = unit(add(directionA, directionB));
  const apart = add(directionB, scale(directionA, -1));
  const sideways = dot(apart, apart) > 1e-9 ? apart : algorithm.stepFor(a.answers[0]);
  const right = unit(add(sideways, scale(up, -dot(sideways, up))));
  const flatten = (v) => [dot(v, right), -dot(v, up)];

  const paths = [a, b].map(({ answers }) => answers
    .map(algorithm.stepFor)
    .reduce((path, step) => [...path, add(path[path.length - 1], step)], [scale(up, 0)])
    .map(flatten));

  const points = paths.flat();
  const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]));
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const zoom = Math.min(300 / width, 210 / height);
  const place = ([x, y]) => [
    200 + (x - (Math.max(...xs) + Math.min(...xs)) / 2) * zoom,
    145 + (y - (Math.max(...ys) + Math.min(...ys)) / 2) * zoom,
  ];

  const drawPerson = ({ name, answers }, i, position) => {
    const path = partOf(paths[i].map(place), position);
    const [start, end] = [path[0], path[path.length - 1]];
    const color = ['#70f', '#000'][i];
    const [labelX, anchor] = [[10, 'start'], [390, 'end']][i];
    return [
      arrow(start, end, i ? '#ccc' : '#d9bfff', 6),
      svg('polyline', { points: path.join(' '), fill: 'none', stroke: color, 'stroke-width': [1.5, 2.25][i] }),
      ...answers.slice(0, Math.floor(position)).map(({ id, yes }, j) => svg('circle',
        { cx: path[j + 1][0], cy: path[j + 1][1], r: [3, 3.75][i], fill: color },
        svg('title', {}, `${algorithm.question(id).text} ${yes ? 'Yes' : 'No'}`))),
      svg('text', { x: labelX, y: 16, 'text-anchor': anchor, fill: color }, name),
    ];
  };

  const describe = (position) => {
    if (position === 0) {
      return 'Before the first answer';
    }
    if (position === a.answers.length) {
      return `${a.name} and ${b.name} end up ${Math.round(degreesApart(directionA, directionB))}° apart`;
    }
    const { id, yes } = a.answers[Math.ceil(position) - 1];
    return `${algorithm.question(id).text} ${yes ? 'Yes' : 'No'}`;
  };

  load(a.answers.length, a.answers.length, (position) => {
    document.querySelector('#steps svg').replaceChildren(
      ...drawPerson(b, 1, b.answers.length),
      ...drawPerson(a, 0, position));
    document.querySelector('#steps figcaption').textContent = describe(position);
  });
};

const startTypes = (algorithm) => {
  const root = document.getElementById('types');
  const $ = (selector) => root.querySelector(selector);

  const chips = TYPES.map(([id, name]) => ({
    id,
    chip: el('button', { type: 'button', onclick: () => pick(id) }, name),
  }));

  const pick = (picked) => {
    const ranked = algorithm.bank
      .filter(({ id }) => id !== picked)
      .map(({ id, text }) => ({ id, text, together: algorithm.goTogether(picked, id) }))
      .sort((a, b) => b.together - a.together);
    const more = ranked.slice(0, 5);
    const less = ranked.slice(-5).reverse().filter(({ together }) => together < -0.4);
    const links = (list) => list.map(({ id, text }) => el('li', {},
      el('button', { type: 'button', onclick: () => follow(id) }, text)));

    chips.forEach(({ id, chip }) => chip.setAttribute('aria-pressed', id === picked));
    $('.question').textContent =
      `People who say yes to “${algorithm.question(picked).text}” are…`;
    $('.more ul').replaceChildren(...links(more));
    $('.less ul').replaceChildren(...links(less));
    $('.less').hidden = !less.length;
  };

  const follow = (id) => {
    pick(id);
    $('.question').focus({ preventScroll: true });
    $('.question').scrollIntoView({ block: 'nearest' });
  };

  $('.chips').prepend(...chips.map(({ chip }) => chip));
  $('.random').onclick = () => pick(
    1 + Math.floor(Math.random() * algorithm.bank.length));
  pick(87);
};

const content = document.getElementById('content');

const start = async () => {
  content.classList.add('loading');
  const [model, learning] = await Promise.all(
    [MODEL, LEARNING].map(async (url) => (await fetch(url)).json()));
  const algorithm = createAlgorithm(model);
  const person = (name) => PEOPLE.find((p) => p.name === name);

  const loadSteps = createPlayer(document.getElementById('steps'), 1000);

  startMatches(algorithm, (you, best) => {
    const [a, b] = you.answers.length
      ? [you, best]
      : [person('Robin Hood'), person('Ebenezer Scrooge')];
    drawSteps(algorithm, loadSteps, a, b);
    drawAngles(algorithm, a, PEOPLE.filter((other) => other !== a));
  });
  startQuiz(algorithm);
  startTypes(algorithm);
  drawSizes(algorithm);
  drawRound(algorithm, 36, [person('Joan of Arc'), person('Sherlock Holmes')]);
  drawArrows(algorithm);
  startLearning(learning);
  content.classList.remove('loading');
};

start().catch((error) => {
  console.error(error);
  content.classList.remove('loading');
  document.querySelectorAll('.demo:not(.controls), .figure:has(svg:empty)')
    .forEach((node) => node.replaceChildren(
      el('p', {}, 'This part didn’t load. Try refreshing the page.')));
});
