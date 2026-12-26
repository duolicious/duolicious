import {
  act,
  messages,
  mockChat,
  open,
  receive,
  scrollToTop,
  setUpEachTest,
  text,
} from './test-harness';

setUpEachTest();

const hasSmallStart = () => /You and Kai.*80% match/.test(text());

const hasLargeStart = () => text().includes('This is the start');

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

test('a long chat has no start until its oldest message loads', async () => {
  mockChat.history.kai = Array.from({ length: 50 }, (_, i) => `n${i}`);
  mockChat.history.kain0 = ['m0'];
  await open();
  await scrollToTop();

  expect(messages()).toEqual(['m0']);
  expect(hasSmallStart()).toBe(false);

  await scrollToTop();

  expect(hasSmallStart()).toBe(true);
});
