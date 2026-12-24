import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { notify } from '../../../events/events';
import {
  addHiddenWords,
  getInboxSettings,
  removeHiddenWords,
  resetInboxSettings,
  setHideRudeIntros,
} from './conversations';

type Response = { ok: boolean };

type ServerSettings = { hide_rude_intros: boolean, hidden_words?: string[] };

const mockJapi = jest.fn<(...args: unknown[]) => Promise<Response>>();
const mockToast = jest.fn();

jest.mock('../../../api/api', () => ({
  japi: (...args: unknown[]) => mockJapi(...args),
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
  send: jest.fn(),
}));

const receiveInbox = (settings?: ServerSettings) =>
  notify('chat-ws-receive', { duo_inbox: { conversations: [], settings } });

const receiveSettings = (settings: ServerSettings) =>
  notify('chat-ws-receive', { duo_inbox_settings: settings });

const hidesRudeIntros = () => getInboxSettings().hideRudeIntros;

const hiddenWords = () => getInboxSettings().hiddenWords;

const holdResponse = () => {
  let respond: (response: Response) => void = () => undefined;

  mockJapi.mockReturnValueOnce(
    new Promise((resolve) => { respond = resolve; }));

  return (response: Response) => respond(response);
};

beforeEach(() => {
  resetInboxSettings();
  mockJapi.mockReset();
  mockJapi.mockResolvedValue({ ok: true });
  mockToast.mockReset();
});

describe('hiding rude intros', () => {
  test('is on until the inbox says otherwise', () => {
    expect(hidesRudeIntros()).toBe(true);

    receiveInbox({ hide_rude_intros: false });

    expect(hidesRudeIntros()).toBe(false);
  });

  test('is on when the server doesn’t have the setting', () => {
    receiveInbox({ hide_rude_intros: false });
    receiveInbox();

    expect(hidesRudeIntros()).toBe(true);
  });

  test('follows changes made on another device', () => {
    receiveSettings({ hide_rude_intros: false });
    expect(hidesRudeIntros()).toBe(false);

    receiveSettings({ hide_rude_intros: true });
    expect(hidesRudeIntros()).toBe(true);
  });

  test('changes at once and is saved on the server', async () => {
    const saving = setHideRudeIntros(false);

    expect(hidesRudeIntros()).toBe(false);

    await saving;

    expect(hidesRudeIntros()).toBe(false);
    expect(mockJapi.mock.calls).toEqual([
      ['patch', '/profile-info', { hide_rude_intros: 'No' }],
    ]);
  });

  test('keeps a change while it’s being saved', async () => {
    const respond = holdResponse();
    const saving = setHideRudeIntros(false);

    receiveInbox({ hide_rude_intros: true });
    expect(hidesRudeIntros()).toBe(false);

    respond({ ok: true });
    await saving;
    expect(hidesRudeIntros()).toBe(false);

    receiveSettings({ hide_rude_intros: true });
    expect(hidesRudeIntros()).toBe(true);
  });

  test('goes back to what the server last said when it can’t be saved', async () => {
    receiveInbox({ hide_rude_intros: false });

    const respond = holdResponse();
    const saving = setHideRudeIntros(true);
    expect(hidesRudeIntros()).toBe(true);

    respond({ ok: false });
    await saving;

    expect(hidesRudeIntros()).toBe(false);
    expect(mockToast.mock.calls).toEqual([
      ['Couldn’t save your filters. Try again later.'],
    ]);
  });
});

describe('hidden words', () => {
  test('come with the inbox', () => {
    expect(hiddenWords()).toEqual([]);

    receiveInbox({ hide_rude_intros: true, hidden_words: ['telegram'] });

    expect(hiddenWords()).toEqual(['telegram']);
  });

  test('are saved one change at a time', async () => {
    receiveInbox({
      hide_rude_intros: true,
      hidden_words: ['telegram', 'crypto'],
    });

    const saving = [
      addHiddenWords(['forex', 'crypto']),
      removeHiddenWords(['telegram']),
    ];

    expect(hiddenWords()).toEqual(['forex', 'crypto']);

    await Promise.all(saving);

    expect(hiddenWords()).toEqual(['forex', 'crypto']);
    expect(mockJapi.mock.calls).toEqual([
      ['patch', '/profile-info', { add_hidden_words: ['forex', 'crypto'] }],
      ['patch', '/profile-info', { remove_hidden_words: ['telegram'] }],
    ]);
  });

  test('keep what another device changes in the meantime', async () => {
    const respond = holdResponse();
    const saving = addHiddenWords(['crypto']);

    receiveSettings({ hide_rude_intros: false, hidden_words: ['telegram'] });

    expect(hiddenWords()).toEqual(['crypto', 'telegram']);
    expect(hidesRudeIntros()).toBe(false);

    respond({ ok: true });
    await saving;

    expect(hiddenWords()).toEqual(['crypto', 'telegram']);
  });

  test('lose only the change that can’t be saved', async () => {
    mockJapi.mockResolvedValueOnce({ ok: false });

    await Promise.all([addHiddenWords(['crypto']), addHiddenWords(['forex'])]);

    expect(hiddenWords()).toEqual(['forex']);
    expect(mockToast).toHaveBeenCalledTimes(1);
  });
});
