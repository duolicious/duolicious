import {
  act,
  connect,
  delayHistory,
  disconnect,
  messages,
  mockChat,
  navigation,
  open,
  receive,
  reconnect,
  scrollToTop,
  sendText,
  setAppState,
  setUpEachTest,
  switchTo,
} from './test-harness';

setUpEachTest();

test('older messages load after the previous chat ran out of them', async () => {
  await open();
  await scrollToTop();

  mockChat.history.alim3 = ['m2'];
  await switchTo('ali');
  await scrollToTop();

  expect(messages()).toEqual(['m2', 'm3']);
});

test('a page of older messages doesn’t show up in the next chat', async () => {
  await open();
  const respond = delayHistory('kaim1');
  await scrollToTop();

  await switchTo('ali');
  await act(async () => respond(['m0']));

  expect(messages()).toEqual(['m3']);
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

test('messages that load while the app is inactive show', async () => {
  const respond = delayHistory('kai');
  await open();
  await setAppState('inactive');
  await act(async () => respond(['m1', 'm2']));

  expect(messages()).toEqual(['m1', 'm2']);
});

test('messages that arrive while older ones load stay', async () => {
  await open();
  const respond = delayHistory('kaim1');
  await scrollToTop();

  await receive('m3');
  await act(async () => respond(['m0']));

  expect(messages()).toEqual(['m0', 'm1', 'm2', 'm3']);
});

test.each([
  ['newer messages', [], ['m2', 'm3'], ['m1', 'm2', 'm3']],
  ['messages before two you have', ['m4', 'm5'], ['m2', 'm3', 'm4', 'm5'], ['m1', 'm2', 'm3', 'm4', 'm5']],
  ['messages before one it lacks', ['m4'], ['m2', 'm3'], ['m1', 'm2', 'm3', 'm4']],
  ['messages after an undelivered one', ['m9', 'm3'], ['m2', 'm3', 'm4'], ['m1', 'm2', 'm9', 'm3', 'm4']],
  ['a page that starts after yours ends', [], ['m4', 'm5'], ['m4', 'm5']],
  ['no messages', [], [], ['m1', 'm2']],
])('reconnecting and finding %s', async (_, received, history, expected) => {
  await open();
  await receive(...received);
  mockChat.history.kai = history;
  await reconnect();

  expect(messages()).toEqual(expected);
});

test('lacking a message you sent from another device replaces the chat', async () => {
  mockChat.own = ['m4'];
  await open();
  await receive('m3', 'm5');
  mockChat.history.kai = ['m3', 'm4', 'm5'];
  await reconnect();

  expect(messages()).toEqual(['m3', 'm4', 'm5']);
});

test.each([
  ['opening a chat', () => disconnect().then(open), ['m1', 'm2'], ['m1', 'm2', 'm8', 'm9']],
  ['missing more than a page', () => open().then(disconnect), ['m4', 'm8'], ['m4', 'm8', 'm9']],
])('messages sent before the page loads stay after %s', async (_, start, page, expected) => {
  await start();
  mockChat.unsent = ['m8'];
  await sendText('m8');

  const respond = delayHistory('kai');
  await connect();
  mockChat.unsent = [];
  await sendText('m9');
  await act(async () => respond(page));

  expect(messages()).toEqual(expected);
});
