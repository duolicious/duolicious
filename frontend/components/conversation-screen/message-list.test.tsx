import { ScrollView } from 'react-native';
import {
  mockChat,
  open,
  receive,
  root,
  scrollTo,
  sendText,
  setUpEachTest,
} from './test-harness';

setUpEachTest();

const scrolls = () =>
  root().findByType(ScrollView).instance.scrollTo.mock.calls;

test.each([
  [0, true],
  [99, true],
  [100, false],
])('a message arriving while you’re %i px from the newest', async (distance, isFollowed) => {
  await open();
  await scrollTo(distance);
  scrolls().length = 0;
  await receive('m3');

  expect(scrolls()).toEqual(isFollowed ? [[{ y: 0, animated: false }]] : []);
});

test('your own message is scrolled to from further up', async () => {
  mockChat.own = ['m3'];
  await open();
  await scrollTo(300);
  scrolls().length = 0;
  await sendText('m3');

  expect(scrolls()).toEqual([[{ y: 0, animated: false }]]);
});
