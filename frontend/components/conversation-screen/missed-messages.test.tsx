import {
  act,
  delayHistory,
  delayReceipt,
  messages,
  mockChat,
  open,
  receive,
  reconnect,
  sendText,
  setOnline,
  setUpEachTest,
} from './test-harness';

setUpEachTest();

test.each([
  ['messages before one you have', ['m5'], ['m2', 'm3', 'm4', 'm5'], ['m1', 'm2', 'm3', 'm4', 'm5']],
  ['no messages', [], [], ['m1', 'm2']],
])('reconnecting and finding %s', async (_, received, history, expected) => {
  await open();
  await receive(...received);
  mockChat.history.kai = history;
  mockChat.history.kaim2 = ['m1'];
  await reconnect();

  expect(messages()).toEqual(expected);
});

test.each([
  ['opening a chat', () => setOnline(false).then(open), ['m1', 'm2', 'm8', 'm9']],
  ['missing a page of messages', () => open().then(() => setOnline(false)), ['m6', 'm7', 'm8', 'm9']],
])('messages you send before the page loads stay after %s', async (_, start, expected) => {
  delayReceipt('m9');
  await start();
  await sendText('m9');
  const respond = delayHistory('kai');
  await setOnline(true);
  await sendText('m8');
  mockChat.history.kaim6 = ['m5'];
  await act(async () => respond(expected.slice(0, 2)));

  expect(messages()).toEqual(expected);
});

test('a refused message stays where it is when newer ones load', async () => {
  mockChat.unsent = ['m9'];
  await open();
  await sendText('m9');
  await receive('m3');
  mockChat.history.kai = ['m1', 'm2', 'm3', 'm4'];
  await reconnect();

  expect(messages()).toEqual(['m1', 'm2', 'm9', 'm3', 'm4']);
});
