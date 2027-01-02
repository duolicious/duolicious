import { ScrollView } from 'react-native';
import {
  act,
  delayHistory,
  messages,
  mockChat,
  open,
  receive,
  root,
  scrollToTop,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

test('older messages load after the previous chat ran out of them', async () => {
  mockChat.history.kaim1 = [];
  await open();
  await scrollToTop();

  mockChat.history.alim3 = ['m2'];
  await switchTo('ali');
  await scrollToTop();

  expect(messages()).toEqual(['m2', 'm3']);
});

test('older messages load when the next chat is scrolled straight to its top', async () => {
  mockChat.history.kaim1 = [];
  await open();
  await scrollToTop();

  mockChat.history.alim3 = ['m2'];
  await switchTo('ali');
  await scrollToTop([0]);

  expect(messages()).toEqual(['m2', 'm3']);
});

test('older messages load even if the previous chat is stuck loading them', async () => {
  delayHistory('kaim1');
  mockChat.history.alim3 = ['m2'];
  await open();
  await scrollToTop();
  await switchTo('ali');
  await scrollToTop();

  expect(messages()).toEqual(['m2', 'm3']);
});

test('a page of older messages doesn’t show up in the next chat or scroll it', async () => {
  const respond = delayHistory('kaim1');
  await open();
  await scrollToTop();

  await switchTo('ali');
  await act(async () => respond(['m0']));

  expect(messages()).toEqual(['m3']);
  expect(root().findByType(ScrollView).instance.scrollTo).not.toHaveBeenCalled();
});

test('messages that arrive while older ones load stay', async () => {
  const respond = delayHistory('kaim1');
  await open();
  await scrollToTop();

  await receive('m3');
  await act(async () => respond(['m0']));

  expect(messages()).toEqual(['m0', 'm1', 'm2', 'm3']);
});
