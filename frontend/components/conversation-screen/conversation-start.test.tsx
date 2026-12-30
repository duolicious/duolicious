import {
  act,
  delayProspect,
  messages,
  mockChat,
  open,
  receive,
  reconnect,
  root,
  scrollToTop,
  setUpEachTest,
  text,
} from './test-harness';
import { LogoActivityIndicator } from '../logo/logo-activity-indicator';

setUpEachTest();

const hasSmallStart = () => /You and Kai.*80% match/.test(text());

const hasLargeStart = () => text().includes('This is the start');

const hasSpinner = () => root().findAllByType(LogoActivityIndicator).length > 0;

test('an empty chat has a spinner until its start loads', async () => {
  mockChat.history.kai = [];
  const respond = delayProspect();
  await open();

  expect([hasSpinner(), hasLargeStart()]).toEqual([true, false]);

  await act(async () => respond());

  expect([hasSpinner(), hasLargeStart()]).toEqual([false, true]);
});

test('messages show before the start loads', async () => {
  const respond = delayProspect();
  await open();

  expect(messages()).toEqual(['m1', 'm2']);
  expect([hasSpinner(), hasSmallStart()]).toEqual([false, false]);

  await act(async () => respond());

  expect(hasSmallStart()).toBe(true);
});

test('an empty chat has the large start until the first message', async () => {
  mockChat.history.kai = [];
  await open();

  expect([hasLargeStart(), hasSmallStart()]).toEqual([true, false]);

  await receive('m1');
  await act(async () => { jest.runOnlyPendingTimers(); });

  expect([hasLargeStart(), hasSmallStart()]).toEqual([false, true]);
});

test('a short chat has the small start above its messages', async () => {
  await open();

  expect([hasLargeStart(), hasSmallStart()]).toEqual([false, true]);
});

test.each([
  ['a long chat', 'n49'],
  ['a long chat with a message stored twice', 'n48'],
])('%s has no start until its oldest message loads', async (_, lastId) => {
  mockChat.history.kai = [
    ...Array.from({ length: 49 }, (_, i) => `n${i}`),
    lastId,
  ];
  mockChat.history.kain0 = ['m0'];
  await open();

  expect(hasSmallStart()).toBe(false);

  await reconnect();

  expect(hasSmallStart()).toBe(false);

  await scrollToTop();

  expect(messages()).toEqual(['m0']);
  expect(hasSmallStart()).toBe(false);

  await scrollToTop();

  expect(hasSmallStart()).toBe(true);
});
