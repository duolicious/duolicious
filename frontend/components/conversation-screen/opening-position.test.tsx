import { Platform, ScrollView } from 'react-native';
import {
  act,
  delayHistory,
  delayReceipt,
  messages,
  mockChat,
  open,
  receive,
  reconnect,
  root,
  scrollToTop,
  sendText,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

afterEach(() => { jest.restoreAllMocks(); });

const list = () => root().findByType(ScrollView);

const scrolls = () => list().instance.scrollToEnd.mock.calls;

const wait = () => act(async () => { jest.runOnlyPendingTimers(); });

const grow = (height: number) =>
  act(async () => list().props.onContentSizeChange(100, height));

const scrollTo = (
  y: number,
  height: number,
  layoutMeasurement = { height: 100 },
) =>
  act(async () => list().props.onScroll({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height },
      layoutMeasurement,
    },
  }));

test('each chat opens at its newest message without scrolling', async () => {
  await open();
  await switchTo('ali');
  await wait();

  expect(scrolls()).toEqual([[{ animated: false }], [{ animated: false }]]);
});

test('a new message is scrolled to', async () => {
  await open();
  await receive('m3');
  await wait();

  expect(scrolls()).toEqual([[{ animated: false }], [{ animated: true }]]);
});

test.each<[typeof Platform.OS, boolean]>([
  ['web', false],
  ['android', true],
])('messages that load above one you sent are scrolled past on %s', async (
  os, animated,
) => {
  const respond = delayHistory('kai');
  await open();
  await sendText('m9');
  await grow(100);
  scrolls().length = 0;
  await act(async () => respond(['m1', 'm2']));
  jest.replaceProperty(Platform, 'OS', os);
  await grow(500);

  expect(scrolls()).toEqual([[{ animated }]]);

  mockChat.history.kai = ['m1', 'm2', 'm3', 'm9'];
  await reconnect();
  await grow(900);

  expect(scrolls()).toHaveLength(2);
});

test('messages that load above one you sent are scrolled past in the next chat too', async () => {
  const layoutMeasurement = { height: 100 };
  const respond = delayHistory('ali');
  await open();
  await grow(500);
  await scrollTo(0, 500, layoutMeasurement);
  await switchTo('ali');
  layoutMeasurement.height = 0;
  await sendText('m9');
  await grow(100);
  scrolls().length = 0;
  await act(async () => respond(['m3']));
  await grow(500);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('a message you’re sending and missed ones that load above it are scrolled to', async () => {
  delayReceipt('m9');
  await open();
  scrolls().length = 0;
  await sendText('m9');
  await wait();

  expect(scrolls()).toEqual([[{ animated: true }]]);

  mockChat.history.kai = ['m2', 'm3'];
  await reconnect();
  await wait();

  expect(scrolls()).toEqual([[{ animated: true }], [{ animated: true }]]);
});

test.each([
  ['at the end', 400],
  ['on the way to the end', 10],
])('a receipt that moves your message up keeps you %s', async (_, y) => {
  const respond = delayReceipt('m5');
  await open();
  await sendText('m5');
  await receive('m9');
  await grow(500);
  await scrollTo(400, 500);
  await scrollTo(5, 500);
  await wait();
  await scrollTo(y, 500);
  scrolls().length = 0;
  await act(async () => respond());

  expect(messages()).toEqual(['m1', 'm2', 'm5', 'm9']);
  expect(scrolls()).toEqual([[{ animated: false }]]);

  await wait();

  expect(scrolls()).toEqual([[{ animated: false }], [{ animated: true }]]);
});

test('messages that move or load above don’t scroll you if you scrolled up', async () => {
  const respond = delayReceipt('m5');
  mockChat.history.kaim1 = ['m0'];
  await open();
  await sendText('m5');
  await receive('m9');
  await grow(500);
  await wait();
  await scrollTo(400, 500);
  await scrollTo(100, 500);
  await scrollTo(150, 500);
  scrolls().length = 0;
  await act(async () => respond());
  await scrollToTop();
  await grow(900);
  await wait();

  expect(messages()).toEqual(['m0', 'm1', 'm2', 'm5', 'm9']);
  expect(scrolls()).toEqual([]);
});

test.each([
  ['a short chat', ['m1', 'm2']],
  ['an empty chat', []],
])('%s that fits on the screen stays put when its height changes', async (
  _, history,
) => {
  mockChat.history.kai = history;
  await open();
  await grow(500);
  scrolls().length = 0;
  await grow(520);

  expect(scrolls()).toEqual([]);
});

test('a message that grows is followed only from the bottom', async () => {
  await open();
  await grow(500);
  await scrollTo(400, 500);
  jest.replaceProperty(Platform, 'OS', 'web');
  scrolls().length = 0;
  await grow(800);

  expect(scrolls()).toEqual([[{ animated: true }]]);

  await scrollTo(400, 800);
  await grow(1100);

  expect(scrolls()).toHaveLength(1);
});

test('a message that grows is followed in the next chat too', async () => {
  await open();
  await grow(500);
  await scrollTo(400, 500);
  await switchTo('ali');
  await grow(500);
  scrolls().length = 0;
  await grow(800);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('a message that grows is followed if the enlarged window shows the end', async () => {
  const layoutMeasurement = { height: 600 };

  await open();
  await grow(900);
  await scrollTo(100, 900, layoutMeasurement);
  layoutMeasurement.height = 780;
  scrolls().length = 0;
  await grow(1200);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});
