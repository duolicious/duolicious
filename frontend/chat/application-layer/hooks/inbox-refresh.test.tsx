import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { refreshStaleInbox } from './inbox-refresh';
import { setActiveConversation } from '../../conversation-priority';
import { markInboxStale } from '../../../events/stale-inbox';

const mockSend = jest.fn<() => Promise<unknown>>();
const mockToast = jest.fn();

jest.mock('../../websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: () => mockSend(),
}));
jest.mock('../../../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));
jest.mock('../../../components/toast', () => ({
  notifyErrorToast: (message: string) => mockToast(message),
}));

describe('refreshing a stale inbox', () => {
  beforeEach(() => {
    setActiveConversation(null);
    mockSend.mockReset();
    mockSend.mockResolvedValue([]);
    mockToast.mockReset();
  });

  test('loads nothing when the inbox is up to date', async () => {
    expect(await refreshStaleInbox()).toBe(true);
    expect(mockSend).not.toHaveBeenCalled();
  });

  test('loads once for everyone who asks while it loads', async () => {
    markInboxStale();

    const results = await Promise.all([refreshStaleInbox(), refreshStaleInbox()]);

    expect(results).toEqual([true, true]);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  test('loads again when something changes while it loads', async () => {
    mockSend.mockImplementationOnce(async () => {
      markInboxStale();
      return [];
    });
    markInboxStale();

    expect(await refreshStaleInbox()).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  test('says so when it fails, and loads again when next asked', async () => {
    mockSend.mockResolvedValueOnce('timeout');
    markInboxStale();

    expect(await refreshStaleInbox()).toBe(false);
    expect(mockToast).toHaveBeenCalledTimes(1);

    expect(await refreshStaleInbox()).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockToast).toHaveBeenCalledTimes(1);
  });
});
