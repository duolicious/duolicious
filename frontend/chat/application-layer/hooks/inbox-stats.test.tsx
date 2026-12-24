import { afterEach, expect, it, jest } from '@jest/globals';
import { notify } from '../../../events/events';
import type { Conversation, Inbox } from '../index';
import { useInboxStats } from './inbox-stats';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('../../websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: jest.fn(),
}));
jest.mock('../../../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));

const intro = (
  personUuid: string,
  lastMessage: string,
  isRude: boolean,
): Conversation => ({
  personUuid,
  urlSlug: null,
  name: personUuid,
  matchPercentage: 50,
  matchScore: 0,
  photoUuid: null,
  photoBlurhash: null,
  lastMessage,
  lastMessageRead: false,
  lastMessageTimestamp: new Date(),
  isAvailableUser: true,
  isVerified: false,
  location: 'intros',
  isRude,
  introScore: null,
  matchesSearchFilters: true,
});

const inbox: Inbox = {
  chats: { conversations: [], conversationsMap: {} },
  intros: {
    conversations: [
      intro('rude', 'You’re dumb', true),
      intro('spam', 'Add me on Telegram', false),
      intro('polite', 'How was your weekend?', false),
    ],
    conversationsMap: {},
  },
  archive: { conversations: [], conversationsMap: {} },
  endTimestamp: null,
};

let renderer: ReturnType<typeof create>;

afterEach(() => act(() => renderer.unmount()));

it('counts unread intros only while they aren’t hidden', () => {
  let numUnread: number | undefined;

  const Badge = () => {
    numUnread = useInboxStats()?.numUnreadIntros;
    return null;
  };

  act(() => { renderer = create(<Badge />); });
  expect(numUnread).toBeUndefined();

  act(() => notify<Inbox>('inbox', inbox));
  expect(numUnread).toBe(2);

  act(() => notify(
    'chat-ws-receive',
    { duo_inbox_settings: { hide_rude_intros: false, hidden_words: [] } },
  ));
  expect(numUnread).toBe(3);

  act(() => notify(
    'chat-ws-receive',
    {
      duo_inbox_settings: {
        hide_rude_intros: false,
        hidden_words: ['telegram'],
      },
    },
  ));
  expect(numUnread).toBe(2);
});
