import { ScrollView } from 'react-native';
import {
  act,
  delayHistory,
  mockChat,
  open,
  receive,
  reconnect,
  root,
  sendText,
  sendVoice,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

const list = () => root().findByType(ScrollView);

const scrolls = () => list().instance.scrollToEnd.mock.calls;

const wait = () => act(async () => { jest.runOnlyPendingTimers(); });

const rest = (ms = 1000) =>
  act(async () => { jest.advanceTimersByTime(ms); });

const grow = (height: number) =>
  act(async () => list().props.onContentSizeChange(100, height));

const resize = (height: number) =>
  act(async () => list().props.onLayout({
    nativeEvent: { layout: { height } },
  }));

const scrollTo = (
  y: number,
  height: number,
  viewportHeight = 100,
  width = 100,
) =>
  act(async () => list().props.onScroll({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { width, height },
      layoutMeasurement: { height: viewportHeight },
    },
  }));

const glide = async (...offsets: number[]) => {
  for (const y of offsets) {
    await scrollTo(y, 1000, 300);
    await rest(16);
  }
};

const openLongChat = async () => {
  await open();
  await resize(300);
  await grow(1000);
  await wait();
  await scrollTo(700, 1000, 300);
  scrolls().length = 0;
};

test.each([
  ['a chat', open],
  ['an empty chat', async () => {
    const respond = delayHistory('kai');
    await open();
    await wait();
    await act(async () => respond([]));
  }],
  ['another chat', async () => {
    await openLongChat();
    await scrollTo(100, 1000, 300);
    await switchTo('ali');
  }],
])('%s opens at its newest message without scrolling', async (_, openChat) => {
  await openChat();
  await wait();

  expect(scrolls()).toContainEqual([{ animated: false }]);
  expect(scrolls()).not.toContainEqual([{ animated: true }]);
});

test.each([
  [0, true],
  [99, true],
  [100, false],
])('a message arriving while you’re %i px from the bottom', async (distance, isFollowed) => {
  await openLongChat();
  await scrollTo(700 - distance, 1000, 300);
  await rest();
  await receive('m3');
  await grow(1100);
  await rest();

  expect(scrolls().length > 0).toBe(isFollowed);
});

test.each([0, 100])('newer messages replacing the chat while you’re %i px from the bottom are scrolled to', async (distance) => {
  await openLongChat();
  await scrollTo(700 - distance, 1000, 300);
  mockChat.history = { kai: ['m4', 'm5'] };
  await reconnect();

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test.each([
  ['text', sendText],
  ['voice', sendVoice],
])('your own %s message is followed from further up', async (_, send) => {
  await openLongChat();
  await scrollTo(100, 1000, 300);
  await rest();
  await send('m3');
  scrolls().length = 0;
  await grow(1100);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('your own message is followed half a second later if the list is gliding', async () => {
  await openLongChat();
  await glide(600, 500);
  const frames = jest.spyOn(global, 'requestAnimationFrame').mockReturnValue(0);
  await sendText('m3');
  frames.mockRestore();
  await glide(400, 350);

  expect(scrolls()).toEqual([]);

  await rest(500);

  expect(scrolls()).toEqual([[{ animated: true }]]);

  await glide(300, 200);
  await rest();

  expect(scrolls()).toHaveLength(1);
});

test.each([100, 400])('a message arriving %i ms after the keyboard closes is followed', async (ms) => {
  await openLongChat();
  await resize(100);
  await scrollTo(900, 1000);
  await scrollTo(700, 1000);
  await rest();
  await resize(300);
  await rest(ms);
  await receive('m3');
  await grow(1100);

  expect(scrolls()).toContainEqual([{ animated: true }]);
});

test('scrolling up right after sending with the keyboard open keeps your place', async () => {
  await openLongChat();
  await resize(100);
  await scrollTo(900, 1000);
  await rest();
  await sendText('m3');
  scrolls().length = 0;
  await scrollTo(700, 1000);
  await rest();

  expect(scrolls()).toEqual([]);
});

test('a message arriving just before the keyboard closes is followed', async () => {
  await openLongChat();
  await resize(100);
  await scrollTo(900, 1000);
  await scrollTo(700, 1000);
  await rest();
  await receive('m3');
  await grow(1100);
  await resize(300);
  scrolls().length = 0;
  await rest();

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('scrolling up right after a message arrives keeps your place', async () => {
  await openLongChat();
  await rest();
  await receive('m3');
  await scrollTo(550, 1000, 300);
  await rest();

  expect(scrolls()).toEqual([]);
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

test('a message that grows after a while is followed', async () => {
  await openLongChat();
  await rest();
  await grow(1200);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test.each([
  ['shorter', 900, 150, 100],
  ['longer', 1200, 300, 100],
  ['wider', 1000, 300, 200],
])('the chat moving up as it gets %s is followed', async (_, height, viewportHeight, width) => {
  await openLongChat();
  await grow(height);
  await scrollTo(600, height, viewportHeight, width);
  scrolls().length = 0;
  await grow(1400);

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

test('the keyboard is followed when the phone stalls while it opens', async () => {
  await openLongChat();
  await resize(200);
  await rest();
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('scrolling up while the keyboard opens keeps your place', async () => {
  await openLongChat();
  await resize(200);
  await wait();
  scrolls().length = 0;
  await scrollTo(600, 1000, 200);
  await resize(100);

  expect(scrolls()).toEqual([]);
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
  await sendText('m3');
  await rest();
  await scrollTo(90, 1000, 300);
  await rest();
  await scrollTo(200, 1000, 300);
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test.each([
  ['during', 100, [[{ animated: true }], [{ animated: false }]]],
  ['long after', 1000, []],
])('the chat changing size %s an unfinished scroll to a new message', async (_, ms, calls) => {
  await openLongChat();
  await scrollTo(100, 1000, 300);
  await rest();
  await sendText('m3');
  await scrollTo(200, 1000, 300);
  await rest(ms);
  scrolls().length = 0;
  await grow(1100);
  await resize(100);

  expect(scrolls()).toEqual(calls);
});

test('scrolling up in one step keeps your place after a new message', async () => {
  await openLongChat();
  await rest();
  await sendText('m3');
  scrolls().length = 0;
  await scrollTo(550, 1000, 300);
  await resize(100);
  await rest();

  expect(scrolls()).toEqual([]);
});

test('the keyboard opening leaves an empty chat where it is', async () => {
  mockChat.history.kai = [];
  await open();
  await resize(300);
  await grow(400);
  await wait();
  scrolls().length = 0;
  await resize(100);
  await grow(300);

  expect(scrolls()).toEqual([]);
});

test('the keyboard is followed in a chat opened after scrolling up another', async () => {
  await openLongChat();
  await scrollTo(100, 1000, 300);
  await switchTo('ali');
  await rest();
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test.each([
  ['right after', 100, []],
  ['long after', 1000, [[{ animated: false }]]],
])('the keyboard reopening %s closing at the bottom', async (_, ms, calls) => {
  await openLongChat();
  await resize(100);
  await scrollTo(900, 1000);
  await scrollTo(700, 1000);
  await rest();
  await resize(300);
  await rest(ms);
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual(calls);
});

test('the keyboard is followed after a GIF shrinks and leaves you at the bottom', async () => {
  await openLongChat();
  await scrollTo(550, 1000, 300);
  await grow(900);
  await rest();
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the list getting taller doesn’t scroll it', async () => {
  await openLongChat();
  await resize(100);
  scrolls().length = 0;
  await resize(200);

  expect(scrolls()).toEqual([]);
});

test('the list getting taller and leaving you short of the bottom is followed', async () => {
  await openLongChat();
  await rest();
  await scrollTo(300, 1000, 600);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('scrolling up after the list got taller keeps your place', async () => {
  await openLongChat();
  await resize(320);
  await rest();
  await scrollTo(400, 1000, 320);

  expect(scrolls()).toEqual([]);
});

test('rounding in the height the list reports doesn’t scroll it', async () => {
  await openLongChat();
  await rest();
  await scrollTo(650, 1000, 300.00006);

  expect(scrolls()).toEqual([]);
});

test('a chat reopened just before its last picture loads is followed', async () => {
  await openLongChat();
  await switchTo('ali');
  await switchTo('kai');
  await scrollTo(500, 1000, 300);
  scrolls().length = 0;
  await grow(1000);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('scrolling is reported on every frame', async () => {
  await open();

  expect(list().props.scrollEventThrottle).toBe(1);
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
  await rest();
  await scrollTo(0, 0, 0);
  await grow(1000);
  await resize(300);

  expect(scrolls()).toEqual([]);
});

test.each([
  ['during', 100, [[{ animated: true }]]],
  ['long after', 1000, []],
])('a profile covering the chat %s an unfinished scroll to a new message', async (_, ms, calls) => {
  await openLongChat();
  await scrollTo(100, 1000, 300);
  await rest();
  await sendText('m3');
  await scrollTo(200, 1000, 300);
  await rest(ms);
  await grow(0);
  await resize(0);
  await wait();
  await resize(0);
  await rest();
  scrolls().length = 0;
  await grow(1000);
  await resize(300);

  expect(scrolls()).toEqual(calls);
});
