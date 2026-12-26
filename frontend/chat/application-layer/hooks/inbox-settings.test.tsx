import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { notify } from '../../../events/events';
import {
  getInboxSettings,
  resetInboxSettings,
  setHideRudeIntros,
} from './conversations';

type Response = { ok: boolean };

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

const receiveInbox = (settings?: { hide_rude_intros: boolean }) =>
  notify('chat-ws-receive', { duo_inbox: { conversations: [], settings } });

const receiveSettings = (settings: { hide_rude_intros: boolean }) =>
  notify('chat-ws-receive', { duo_inbox_settings: settings });

const hidesRudeIntros = () => getInboxSettings().hideRudeIntros;

const holdResponse = () => {
  let respond: (response: Response) => void = () => undefined;

  mockJapi.mockReturnValueOnce(
    new Promise((resolve) => { respond = resolve; }));

  return (response: Response) => respond(response);
};

describe('hiding rude intros', () => {
  beforeEach(() => {
    resetInboxSettings();
    mockJapi.mockReset();
    mockJapi.mockResolvedValue({ ok: true });
    mockToast.mockReset();
  });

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
