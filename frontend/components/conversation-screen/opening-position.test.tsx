import { ScrollView } from 'react-native';
import {
  act,
  delayHistory,
  open,
  receive,
  root,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

const list = () => root().findByType(ScrollView);

const scrolls = () => list().instance.scrollToEnd.mock.calls;

const wait = () => act(async () => { jest.runOnlyPendingTimers(); });

const grow = (height: number) =>
  act(async () => list().props.onContentSizeChange(100, height));

const resize = (height: number) =>
  act(async () => list().props.onLayout({
    nativeEvent: { layout: { height } },
  }));

const scrollTo = (y: number, height: number, viewportHeight = 100) =>
  act(async () => list().props.onScroll({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height },
      layoutMeasurement: { height: viewportHeight },
    },
  }));

const openLongChat = async () => {
  await open();
  await resize(300);
  await grow(1000);
  await scrollTo(700, 1000, 300);
  await wait();
  scrolls().length = 0;
};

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

test('a message that grows is followed only from the bottom', async () => {
  await open();
  await grow(500);
  await scrollTo(400, 500);
  scrolls().length = 0;
  await grow(800);

  expect(scrolls()).toEqual([[{ animated: true }]]);

  await scrollTo(700, 800);
  await scrollTo(400, 800);
  await grow(1100);

  expect(scrolls()).toHaveLength(1);

  await scrollTo(1000, 1100);
  await grow(1400);

  expect(scrolls()).toHaveLength(2);
});

test('GIFs that load one after another are followed', async () => {
  await openLongChat();
  await grow(1200);
  await scrollTo(750, 1400, 300);
  await grow(1400);

  expect(scrolls()).toEqual([[{ animated: true }], [{ animated: true }]]);
});

test('a chat that shrinks while it opens is followed', async () => {
  await open();
  await scrollTo(700, 1000, 300);
  await scrollTo(600, 900, 150);
  scrolls().length = 0;
  await grow(900);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('the keyboard opening is followed only from the bottom', async () => {
  await open();
  await resize(100);
  await grow(500);
  await scrollTo(400, 500);
  scrolls().length = 0;
  await resize(50);

  expect(scrolls()).toEqual([[{ animated: false }]]);

  await resize(100);
  await scrollTo(300, 500);
  await resize(50);
  await resize(100);
  await resize(50);

  expect(scrolls()).toHaveLength(1);

  await resize(100);
  await scrollTo(301, 500);
  await resize(50);

  expect(scrolls()).toHaveLength(2);
});

test('the keyboard is followed at each step, and again on the next frame', async () => {
  await openLongChat();
  await resize(200);
  await resize(100);

  expect(scrolls()).toHaveLength(2);

  await wait();

  expect(scrolls()).toEqual(Array(4).fill([{ animated: false }]));
});

test('the keyboard is followed when a scroll event reports it first', async () => {
  await openLongChat();
  await scrollTo(700, 1000, 100);
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the keyboard is followed on the way to a new message', async () => {
  await openLongChat();
  await scrollTo(100, 1000, 300);
  await receive('m3');
  await wait();
  await scrollTo(200, 1000, 300);
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the keyboard is followed in a chat opened after scrolling up another', async () => {
  await openLongChat();
  await scrollTo(100, 1000, 300);
  await switchTo('ali');
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the keyboard reopening is followed after closing at the bottom', async () => {
  await openLongChat();
  await resize(100);
  await scrollTo(900, 1000);
  await scrollTo(700, 1000);
  await resize(300);
  await wait();
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the keyboard reopening keeps your place if a message grew meanwhile', async () => {
  await openLongChat();
  await resize(100);
  await scrollTo(900, 1000);
  await scrollTo(700, 1000);
  await grow(1400);
  await resize(300);
  await wait();
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([]);
});

test('the keyboard covering a chat too short to scroll is followed', async () => {
  await open();
  await resize(100);
  await grow(90);
  scrolls().length = 0;
  await resize(50);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the list getting taller doesn’t scroll it', async () => {
  await openLongChat();
  await resize(100);
  scrolls().length = 0;
  await resize(200);

  expect(scrolls()).toEqual([]);
});

test('a message that grows after the list gets taller is followed', async () => {
  await openLongChat();
  await scrollTo(500, 1000, 500);
  await resize(500);
  await grow(1200);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('scrolling is reported while it happens', async () => {
  await open();

  expect(list().props.scrollEventThrottle).toBeGreaterThan(0);
});

test('older messages keep your place', async () => {
  await openLongChat();
  await scrollTo(200, 1000, 300);
  await scrollTo(800, 1600, 300);
  await grow(1600);

  expect(scrolls()).toEqual([]);
});

test.each([
  [0, [[{ y: 2, animated: false }]]],
  [300, []],
])('older messages arriving %i px from the top', async (y, nudges) => {
  await openLongChat();
  const respond = delayHistory('kaim1');
  await scrollTo(200, 1000, 300);
  await scrollTo(0, 1000, 300);
  await scrollTo(y, 1000, 300);
  await act(async () => respond(['m0']));

  expect(list().instance.scrollTo.mock.calls).toEqual(nudges);
});

test('the screen getting wider keeps your place', async () => {
  await openLongChat();
  await scrollTo(500, 1000, 300);
  await scrollTo(400, 700, 200);
  await resize(200);
  await grow(700);

  expect(scrolls()).toEqual([]);
});

test('the screen getting narrower keeps your place', async () => {
  await openLongChat();
  await scrollTo(500, 1000, 300);
  await resize(700);
  await grow(1400);
  await wait();
  await grow(1500);

  expect(scrolls()).toEqual([]);
});

test('a profile covering the chat keeps your place', async () => {
  await openLongChat();
  await scrollTo(200, 1000, 300);
  await grow(0);
  await resize(0);
  await wait();
  await scrollTo(0, 0, 0);
  await grow(1000);
  await resize(300);

  expect(scrolls()).toEqual([]);
});
