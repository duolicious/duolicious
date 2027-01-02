import { fetchConversationAndNotify } from './message';

const mockSend = jest.fn();

jest.mock('../../websocket-layer', () => ({ send: () => mockSend() }));
jest.mock('../../../notifications/notifications', () => ({}));

test.each([
  [49, true],
  [50, false],
])('whether a page of %i messages is the start of a chat: %s', async (
  length, isStart,
) => {
  mockSend.mockResolvedValue(Array.from({ length }, (_, id) => ({ id })));

  expect(await fetchConversationAndNotify('kai')).toMatchObject({ isStart });
});
