import {
  messages,
  mockChat,
  open,
  receive,
  scrollToTop,
  sendText,
  setUpEachTest,
} from './test-harness';

setUpEachTest();

test('older messages load even if the first message on screen was refused', async () => {
  mockChat.unsent = ['m1'];
  mockChat.history = { kai: [], kaim2: ['m0'] };
  await open();
  await sendText('m1');
  await receive('m2');
  await scrollToTop();

  expect(messages()).toEqual(['m0', 'm1', 'm2']);
});
