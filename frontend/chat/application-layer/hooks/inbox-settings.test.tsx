import { beforeEach, expect, jest, test } from '@jest/globals';
import { notify } from '../../../events/events';
import { markInboxStale } from '../../../events/stale-inbox';
import { setActiveConversation } from '../../conversation-priority';
import {
  addHiddenWords,
  getInboxSettings,
  removeHiddenWord,
  resetInboxSettings,
  setHideRudeIntros,
} from './conversations';
import { refreshStaleInbox } from './inbox-refresh';

const mockRequests: unknown[] = [];
const mockToast = jest.fn();

let mockIsSaved: boolean;
let mockSettings: { hide_rude_intros: boolean, hidden_words: string[] };

const mockReceiveInbox = () => notify('chat-ws-receive', {
  duo_inbox: { conversations: [], settings: mockSettings },
});

jest.mock('../../../api/api', () => ({
  japi: async (_method: string, _endpoint: string, body: unknown) => {
    await new Promise((resolve) => setTimeout(resolve));
    mockRequests.push(body);
    return { ok: mockIsSaved };
  },
}));
jest.mock('../../../components/toast', () => ({
  notifyErrorToast: (message: string) => mockToast(message),
}));
jest.mock('../../../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));
jest.mock('../../websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: async () => {
    mockRequests.push('inbox');
    mockReceiveInbox();
    return [];
  },
}));

beforeEach(() => {
  setActiveConversation(null);
  notify('chat-is-online', true);
  resetInboxSettings();
  mockRequests.length = 0;
  mockIsSaved = true;
  mockSettings = { hide_rude_intros: true, hidden_words: ['telegram', 'crypto'] };
  mockReceiveInbox();
});

test('an out-of-date inbox doesn’t change the settings', async () => {
  mockSettings.hide_rude_intros = false;
  markInboxStale();
  mockReceiveInbox();

  expect(getInboxSettings().hideRudeIntros).toBe(true);

  await refreshStaleInbox();

  expect(getInboxSettings().hideRudeIntros).toBe(false);
});

test('hidden words change at once and are saved before the inbox reloads', async () => {
  addHiddenWords(['forex', 'crypto']);
  removeHiddenWord('telegram');

  expect(getInboxSettings().hiddenWords).toEqual(['forex', 'crypto']);

  await refreshStaleInbox();

  expect(mockRequests).toEqual([
    { add_hidden_words: ['forex', 'crypto'] },
    { remove_hidden_word: 'telegram' },
    'inbox',
  ]);
});

test('a setting that can’t be saved goes back when the inbox reloads', async () => {
  mockIsSaved = false;
  setHideRudeIntros(false);

  expect(getInboxSettings().hideRudeIntros).toBe(false);

  await refreshStaleInbox();

  expect(getInboxSettings().hideRudeIntros).toBe(true);
  expect(mockRequests).toEqual([{ hide_rude_intros: 'No' }, 'inbox']);
  expect(mockToast).toHaveBeenCalledTimes(1);
});
