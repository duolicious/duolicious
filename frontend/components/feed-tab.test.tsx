import { expect, jest, test } from '@jest/globals';
import { japi } from '../api/api';
import { DefaultFlashList } from './default-flat-list';
import { FeedTab } from './feed-tab';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('../api/api', () => ({ japi: jest.fn() }));
jest.mock('../chat/websocket-layer', () => ({}));
jest.mock('../hide-and-block/hide-and-block', () => ({}));
jest.mock('../navigation/use-profile-link', () => ({}));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: () => {} }));
jest.mock('./audio-player', () => ({}));
jest.mock('./default-flat-list', () => ({ DefaultFlashList: () => null }));
jest.mock('./quiz-card', () => ({}));
jest.mock('./top-nav-bar', () => ({ DuoliciousTopNavBar: () => null }));

const makePerson = (name: string) => ({
  type: 'joined',
  time: '',
  online_time: '',
  came_online_time: `when ${name} came online`,
  person_uuid: name,
  url_slug: null,
  name,
  photo_uuid: null,
  photo_blurhash: null,
  is_verified: false,
  match_percentage: 50,
  age: null,
  gender: '',
  location: null,
});

const ada = makePerson('Ada');
const bo = makePerson('Bo');

const answer = (...people: (typeof ada)[]) => ({
  ok: true,
  clientError: false,
  json: people,
  text: undefined,
  status: 200,
  validationErrors: null,
});

const openFeed = () => {
  let renderer: ReturnType<typeof create>;
  act(() => { renderer = create(<FeedTab />); });

  return (pageNumber: number): Promise<unknown> => {
    act(() => renderer.update(<FeedTab />));

    return renderer.root.findByType(DefaultFlashList).props.fetchPage(pageNumber);
  };
};

const expectLastRequestAfter = (person: typeof ada) =>
  expect(jest.mocked(japi).mock.lastCall?.[1])
    .toBe(`/feed-v2?before=${encodeURIComponent(person.came_online_time)}`);

test('refreshing doesn’t empty the feed', async () => {
  jest.mocked(japi).mockResolvedValue(answer(ada));
  const fetchPage = openFeed();

  expect(await Promise.all([fetchPage(1), fetchPage(1)])).toEqual([null, [ada]]);
  expect(await fetchPage(1)).toEqual([ada]);
});

test('refreshing starts again from the newest people', async () => {
  jest.mocked(japi).mockClear().mockResolvedValue(answer(ada));
  const fetchPage = openFeed();

  await fetchPage(1);
  await fetchPage(1);

  const [firstRequest, refreshRequest] = jest.mocked(japi).mock.calls;
  expect(refreshRequest).toEqual(firstRequest);
});

test('opening a second feed leaves the first alone', async () => {
  jest.mocked(japi)
    .mockResolvedValueOnce(answer(ada))
    .mockResolvedValue(answer(bo));
  const fetchPage = openFeed();
  const fetchPageOfSecond = openFeed();

  expect(await Promise.all([fetchPage(1), fetchPageOfSecond(1)]))
    .toEqual([[ada], [bo]]);

  expect(await fetchPage(2)).toEqual([bo]);
  expectLastRequestAfter(ada);
});

test('someone on two pages is shown once', async () => {
  jest.mocked(japi)
    .mockResolvedValueOnce(answer(ada))
    .mockResolvedValueOnce(answer(ada, bo));
  const fetchPage = openFeed();

  await fetchPage(1);
  expect(await fetchPage(2)).toEqual([bo]);
});

test('a first page that only gets through hours later has whoever came online since', async () => {
  const hoursLater = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
  const cy = { ...makePerson('Cy'), came_online_time: hoursLater };

  jest.mocked<(method: string, endpoint: string) => Promise<unknown>>(japi)
    .mockImplementation(async (_method, endpoint) => {
      const before = decodeURIComponent(endpoint.split('before=')[1]);

      return cy.came_online_time < before ? answer(cy) : answer();
    });

  expect(await openFeed()(1)).toEqual([cy]);
});

test.each([1, 2])('a late page %s from before the refresh doesn’t change the next one', async (pageNumber) => {
  let answerLate = () => {};
  jest.mocked(japi)
    .mockReturnValueOnce(new Promise((resolve) => {
      answerLate = () => resolve(answer(bo));
    }))
    .mockResolvedValueOnce(answer(ada))
    .mockResolvedValueOnce(answer(bo));
  const fetchPage = openFeed();

  const late = fetchPage(pageNumber);
  await fetchPage(1);
  answerLate();
  expect(await late).toBeNull();

  expect(await fetchPage(2)).toEqual([bo]);
  expectLastRequestAfter(ada);
});
