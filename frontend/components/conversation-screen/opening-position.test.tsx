import { ScrollView } from 'react-native';
import {
  act,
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

const layOut = (height: number) =>
  act(async () => list().props.onLayout({ nativeEvent: { layout: { height } } }));

const grow = (height: number) =>
  act(async () => list().props.onContentSizeChange(100, height));

const scrollTo = (y: number, height: number) =>
  act(async () => list().props.onScroll({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height },
      layoutMeasurement: { height: 100 },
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

test('a message that outgrows the window is followed', async () => {
  await open();
  await layOut(600);
  await grow(400);
  scrolls().length = 0;
  await grow(900);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});

test('a message that grows is followed while the keyboard is open', async () => {
  await open();
  await layOut(600);
  await grow(500);
  await layOut(300);
  scrolls().length = 0;
  await grow(800);

  expect(scrolls()).toEqual([[{ animated: true }]]);
});
