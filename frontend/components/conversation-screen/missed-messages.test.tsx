import * as _ from 'lodash';
import {
  act,
  delayHistory,
  messages,
  mockChat,
  navigation,
  open,
  receive,
  reconnect,
  sendText,
  setAppState,
  setOnline,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

const fullPage = [..._.times(48, (i) => `m2${i + 10}`), 'm6', 'm7'];

test.each([
  ['newer messages', [], ['m2', 'm3'], ['m1', 'm2', 'm3']],
  ['messages before one you have', ['m5'], ['m2', 'm3', 'm4', 'm5'], ['m1', 'm2', 'm3', 'm4', 'm5']],
  ['messages before one it lacks', ['m4'], ['m2', 'm3'], ['m1', 'm2', 'm3', 'm4']],
  ['no messages', [], [], ['m1', 'm2']],
])('reconnecting and finding %s', async (_, received, history, expected) => {
  await open();
  await receive(...received);
  mockChat.history.kai = history;
  await reconnect();

  expect(messages()).toEqual(expected);
});

test('missing a page of messages shows the chat from that page on', async () => {
  await open();
  mockChat.history.kai = fullPage;
  await reconnect();

  expect(messages()).toEqual(['m6', 'm7']);
});

test.each([
  ['opening a chat', () => setOnline(false).then(open), ['m1', 'm2'], ['m1', 'm2', 'm8', 'm9']],
  ['missing a page of messages', () => open().then(() => setOnline(false)), fullPage, ['m6', 'm7', 'm8', 'm9']],
])('messages you send before the page loads stay after %s', async (_, start, history, expected) => {
  mockChat.unsent = ['m8', 'm9'];
  await start();
  await sendText('m8');
  const respond = delayHistory('kai');
  await setOnline(true);
  await sendText('m9');
  mockChat.unsent = ['m8'];
  await act(async () => respond(history));

  expect(messages()).toEqual(expected);
});

test('a refused message stays where it is when newer ones load', async () => {
  mockChat.unsent = ['m9'];
  await open();
  await sendText('m9');
  await receive('m3');
  mockChat.history.kai = ['m2', 'm3', 'm4'];
  await reconnect();

  expect(messages()).toEqual(['m1', 'm2', 'm9', 'm3', 'm4']);
});

test('messages that load while the app is inactive show', async () => {
  const respond = delayHistory('kai');
  await open();
  await setAppState('inactive');
  await act(async () => respond(['m1', 'm2']));

  expect(messages()).toEqual(['m1', 'm2']);
});

test('the first page of messages doesn’t show up in the next chat', async () => {
  const respond = delayHistory('kai');
  await open();
  await switchTo('ali');
  await act(async () => respond(['m1', 'm2']));

  expect(messages()).toEqual(['m3']);
});

test('a message that arrives as you switch chats doesn’t show up in the next chat', async () => {
  await open();
  navigation.setOptions.mockImplementationOnce(() =>
    mockChat.receive?.({ type: 'chat-text', id: 'm9' }));
  await switchTo('ali');

  expect(messages()).toEqual(['m3']);
});
