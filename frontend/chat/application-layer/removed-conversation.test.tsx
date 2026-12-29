import { setActiveConversation } from '../conversation-priority';
import {
  fetchConversation,
  getInbox,
  refreshInbox,
  removeConversation,
} from './index';

const mockSend = jest.fn();

jest.mock('../websocket-layer', () => ({ send: () => mockSend() }));
jest.mock('../../notifications/notifications', () => ({}));

const deleteBeforeAnswering = (answer: Record<string, string | Date>) => mockSend
  .mockImplementationOnce(async () => {
    removeConversation({ personUuid: 'kai' });
    return [answer];
  })
  .mockResolvedValueOnce([]);

beforeEach(() => {
  mockSend.mockReset();
  setActiveConversation(null);
});

test('a deleted conversation leaves the inbox', async () => {
  mockSend.mockResolvedValueOnce(['kai', 'ali'].map((personUuid) =>
    ({ personUuid, location: 'chats', lastMessageTimestamp: new Date() })));
  await refreshInbox();

  removeConversation({ personUuid: 'kai' });

  expect(getInbox()?.chats.conversations)
    .toMatchObject([{ personUuid: 'ali' }]);
});

describe('answers that were built before a conversation was deleted', () => {
  test('don’t bring the conversation back to the inbox', async () => {
    deleteBeforeAnswering({ personUuid: 'kai', location: 'chats' });

    await refreshInbox();

    expect(getInbox()?.chats.conversations).toEqual([]);
  });

  test('don’t bring its messages back', async () => {
    deleteBeforeAnswering({ id: 'm1', timestamp: new Date() });

    expect(await fetchConversation('kai')).toEqual([]);
  });
});
