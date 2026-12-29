import {
  messages,
  mockChat,
  open,
  scrollToTop,
  setUpEachTest,
} from './test-harness';

setUpEachTest();

test('older messages load even if the first message on screen was refused', async () => {
  mockChat.unsent = ['m1'];
  mockChat.history.kaim2 = ['m0'];
  await open();
  await scrollToTop();

  expect(messages()).toEqual(['m0', 'm1', 'm2']);
});
