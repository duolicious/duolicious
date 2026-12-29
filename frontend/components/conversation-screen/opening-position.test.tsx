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

const grow = (height: number) =>
  act(async () => list().props.onContentSizeChange(100, height));

const resize = (height: number) =>
  act(async () => list().props.onLayout({
    nativeEvent: { layout: { height } },
  }));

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

test('the keyboard opening is followed only from the bottom', async () => {
  await open();
  await grow(500);
  await scrollTo(400, 500);
  scrolls().length = 0;
  await resize(50);

  expect(scrolls()).toEqual([[{ animated: false }]]);

  await scrollTo(200, 500);
  await resize(50);

  expect(scrolls()).toHaveLength(1);
});

test('the keyboard reopening is followed after closing at the bottom', async () => {
  await open();
  await resize(300);
  await grow(1000);
  await scrollTo(700, 1000);
  await resize(300);
  scrolls().length = 0;
  await resize(100);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});

test('the keyboard covering a chat too short to scroll is followed', async () => {
  await open();
  await resize(100);
  await grow(90);
  scrolls().length = 0;
  await resize(50);

  expect(scrolls()).toEqual([[{ animated: false }]]);
});
