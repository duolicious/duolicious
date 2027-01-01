import {
  act,
  delay,
  messages,
  mockChat,
  open,
  receive,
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
  const respond = delay('prospect');
  await open();

  expect([hasSpinner(), hasLargeStart()]).toEqual([true, false]);

  await act(async () => respond());

  expect([hasSpinner(), hasLargeStart()]).toEqual([false, true]);
});

test('messages show before the start loads', async () => {
  const respond = delay('prospect');
  await open();

  expect(messages()).toEqual(['m1', 'm2']);
  expect([hasSpinner(), hasSmallStart()]).toEqual([false, false]);

  await act(async () => respond());

  expect(hasSmallStart()).toBe(true);
});

test('messages show together with the message box', async () => {
  const respond = delay('draft');
  await open();

  expect([hasSpinner(), messages()]).toEqual([true, []]);

  await act(async () => respond());

  expect(messages()).toEqual(['m1', 'm2']);
  expect(text()).toContain('composer');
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
  ['a long chat', 'n59'],
  ['a long chat with a message stored twice', 'n58'],
])('%s has no start until its oldest message loads', async (_, lastId) => {
  mockChat.history.kai = [
    ...Array.from({ length: 49 }, (_, i) => `n${i + 10}`),
    lastId,
  ];
  mockChat.history.kain10 = ['m0'];
  await open();
  await scrollToTop();

  expect(messages()).toEqual(['m0']);
  expect(hasSmallStart()).toBe(false);

  await scrollToTop();

  expect(hasSmallStart()).toBe(true);
});
