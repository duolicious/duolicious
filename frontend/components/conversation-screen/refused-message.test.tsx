import {
  messages,
  mockChat,
  open,
  reconnect,
  scrollToTop,
  sendText,
  setUpEachTest,
} from './test-harness';

setUpEachTest();

test('older messages load even if the first message on screen was refused', async () => {
  mockChat.unsent = ['m9'];
  await open();
  await sendText('m9');
  mockChat.history = { kai: ['m6', 'm7'], kaim6: ['m5'] };
  await reconnect();
  await scrollToTop();

  expect(messages()).toEqual(['m9', 'm5', 'm6', 'm7']);
});
