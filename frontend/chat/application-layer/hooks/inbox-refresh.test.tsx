import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { refreshInbox } from '../index';
import { refreshStaleInbox } from './inbox-refresh';
import { setActiveConversation } from '../../conversation-priority';
import { lastEvent, notify } from '../../../events/events';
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
    notify('chat-is-online', true);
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

  test('doesn’t settle for an answer to an earlier request', async () => {
    let answer = (_: unknown) => {};
    mockSend.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    refreshInbox();
    markInboxStale();

    const refresh = refreshStaleInbox();
    await new Promise((resolve) => setTimeout(resolve));
    expect(mockSend).toHaveBeenCalledTimes(1);

    answer([]);
    expect(await refresh).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  test('waits for the chat to reconnect', async () => {
    mockSend.mockImplementation(async () =>
      lastEvent('chat-is-online') ? [] : 'timeout');
    notify('chat-is-online', false);
    markInboxStale();

    setTimeout(() => notify('chat-is-online', false));
    setTimeout(() => notify('chat-is-online', true), 10);

    expect(await refreshStaleInbox()).toBe(true);
    expect(mockToast).not.toHaveBeenCalled();
  });

  test('says so when the chat stays disconnected', async () => {
    jest.useFakeTimers();
    notify('chat-is-online', false);
    markInboxStale();

    const refresh = refreshStaleInbox();
    await jest.advanceTimersByTimeAsync(30000);
    jest.useRealTimers();

    expect(await refresh).toBe(false);
    expect(mockToast).toHaveBeenCalledTimes(1);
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
