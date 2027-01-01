import { ScrollView } from 'react-native';
import {
  act,
  delayHistory,
  open,
  receive,
  root,
  sendText,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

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

test('messages that load above one you sent are scrolled past', async () => {
  const respond = delayHistory('kai');
  await open();
  await sendText('m9');
  await grow(100);
  scrolls().length = 0;
  await act(async () => respond(['m1', 'm2']));
  await grow(500);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('a message that grows is followed only from the bottom', async () => {
  await open();
  await grow(500);
  await scrollTo(400, 500);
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
