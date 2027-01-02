import {
  act,
  delayHistory,
  messages,
  mockChat,
  open,
  receive,
  reconnect,
  scrollToTop,
  sendText,
  setUpEachTest,
} from './test-harness';

setUpEachTest();

test('a refused message is away until the messages around it load', async () => {
  mockChat.unsent = ['m9'];
  await open();
  await sendText('m9');
  mockChat.history = { kai: ['m6', 'm7'], kaim6: ['m4', 'm5'], kaim4: ['m1', 'm2', 'm3'] };
  await reconnect();

  expect(messages()).toEqual(['m6', 'm7']);

  await scrollToTop();

  expect(messages()).toEqual(['m4', 'm5', 'm6', 'm7']);

  await scrollToTop();

  expect(messages()).toEqual(['m1', 'm2', 'm9', 'm3', 'm4', 'm5', 'm6', 'm7']);
});

test('the chat loads when you scroll up, even if only a refused message shows', async () => {
  mockChat.unsent = ['m9'];
  delayHistory('kai');
  await open();
  await sendText('m9');
  const respond = delayHistory('kai');
  await scrollToTop();
  await receive('m3');
  await act(async () => respond(['m1', 'm2', 'm3']));

  expect(messages()).toEqual(['m1', 'm2', 'm3', 'm9']);
});
