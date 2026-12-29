import { setActiveConversation } from '../conversation-priority';
import {
  getInbox,
  login,
  refreshInbox,
  sendMessage,
} from './index';

const mockSend = jest.fn();

jest.mock('../websocket-layer', () => ({ send: () => mockSend() }));
jest.mock('../../notifications/notifications', () => ({}));

const loadInbox = async (location: string) => {
  mockSend.mockResolvedValueOnce([{
    personUuid: 'kai',
    name: 'Kai',
    location,
    lastMessage: 'old',
    lastMessageRead: false,
    lastMessageTimestamp: new Date(0),
  }]);
  await refreshInbox();
};

const sendTo = async (personUuid: string) => {
  mockSend.mockResolvedValueOnce({ status: 'sent' });
  await sendMessage(personUuid, { type: 'chat-text', text: 'new' }, 'm1');
};

beforeAll(async () => {
  setActiveConversation(null);
  mockSend.mockResolvedValue('timeout');
  await login('me', 'password');
});

test.each([
  ['chats', 'chats'],
  ['intros', 'chats'],
  ['archive', 'archive'],
] as const)('sending to someone in %s updates their entry in %s', async (before, after) => {
  await loadInbox(before);
  await sendTo('kai');

  const inbox = getInbox();
  const sections = [inbox?.chats, inbox?.intros, inbox?.archive];

  expect(sections.flatMap((s) => s?.conversations)).toHaveLength(1);
  expect(inbox?.[after].conversations).toMatchObject([{
    name: 'Kai',
    location: after,
    lastMessage: 'new',
    lastMessageRead: true,
  }]);
  expect(inbox?.[after].conversations[0].lastMessageTimestamp.getTime())
    .toBeGreaterThan(0);
  expect(inbox?.[after].conversationsMap.kai.lastMessage).toBe('new');
});

test('sending to someone new adds nothing to the inbox', async () => {
  await loadInbox('chats');
  await sendTo('ali');

  expect(getInbox()?.chats.conversations).toMatchObject([{ lastMessage: 'old' }]);
  expect(getInbox()?.intros.conversations).toEqual([]);
  expect(getInbox()?.archive.conversations).toEqual([]);
});
