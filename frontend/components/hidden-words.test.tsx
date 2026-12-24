import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { StyleSheet, Text, TextInput, TextStyle } from 'react-native';
import { HiddenWords } from './hidden-words';
import { notify } from '../events/events';
import type { Inbox } from '../chat/application-layer';
import {
  getInboxSettings,
  resetInboxSettings,
} from '../chat/application-layer/hooks/conversations';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

type Response = { ok: boolean };

const mockJapi = jest.fn(async (): Promise<Response> => ({ ok: true }));

jest.mock('../api/api', () => ({ japi: () => mockJapi() }));
jest.mock('./toast', () => ({ notifyErrorToast: jest.fn() }));
jest.mock('./top-nav-bar', () => ({ TopNavBar: () => null }));
jest.mock('../chat/websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: jest.fn(),
}));
jest.mock('../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));

const emptyInbox: Inbox = {
  chats: { conversations: [], conversationsMap: {} },
  intros: { conversations: [], conversationsMap: {} },
  archive: { conversations: [], conversationsMap: {} },
  endTimestamp: null,
};

const receiveInbox = (hiddenWords: string[]) => act(() => {
  notify('chat-ws-receive', {
    duo_inbox_settings: { hide_rude_intros: true, hidden_words: hiddenWords },
  });
  notify<Inbox>('inbox', emptyInbox);
});

let renderer: ReturnType<typeof create>;

const render = (wordToFind = '') => {
  act(() => {
    renderer = create(<HiddenWords wordToFind={wordToFind} />);
  });

  const input = () => renderer.root.findByType(TextInput).props;

  const texts = (): string[] => renderer.root
    .findAllByType(Text)
    .map(({ props }: { props: { children: unknown, style: TextStyle } }) => {
      const isStruck =
        StyleSheet.flatten(props.style).textDecorationLine === 'line-through';

      return isStruck ? `-${props.children}` : props.children;
    })
    .filter((text: unknown) => typeof text === 'string' && !/^.$/u.test(text));

  return {
    texts,
    query: (): string => input().value,
    type: (text: string) => act(() => input().onChangeText(text)),
    enter: () => act(async () => input().onSubmitEditing()),
    press: (label: string) => act(async () => renderer.root
      .findAll(({ props }: { props: Record<string, unknown> }) =>
        props['aria-label'] === label && typeof props.onPress === 'function')[0]
      .props.onPress()),
    hide: () => act(async () => renderer.root
      .findAll(({ props }: { props: Record<string, unknown> }) =>
        Array.isArray(props.words) && typeof props.onPress === 'function')[0]
      .props.onPress()),
  };
};

const saved = () => getInboxSettings().hiddenWords;

describe('HiddenWords', () => {
  afterEach(() => {
    act(() => {
      renderer.unmount();
      resetInboxSettings();
      notify<Inbox | null>('inbox', null);
    });
  });

  test('says so when there are none, once it knows', () => {
    const { texts, type } = render();

    expect(texts()).toEqual([]);

    receiveInbox([]);

    expect(texts()).toEqual(['You haven’t hidden any words']);

    type('crypto');

    expect(texts()).toEqual(['Hide “crypto”']);
  });

  test('adds a typed word to the top of the list', async () => {
    receiveInbox(['telegram', 'crypto']);

    const { texts, query, type, enter } = render();

    type('  OnlyFans ');

    expect(texts()).toEqual(['Hide “onlyfans”']);

    await enter();

    expect(query()).toBe('');
    expect(texts()).toEqual(['onlyfans', 'telegram', 'crypto']);
    expect(saved()).toEqual(['onlyfans', 'telegram', 'crypto']);
  });

  test('adds several words at once', async () => {
    receiveInbox(['telegram']);

    const { texts, type, hide } = render();

    type('Snapchat, telegram,, sugar  daddy,snapchat');

    expect(texts()).toEqual(['Hide 2 words', 'telegram']);

    await hide();

    expect(saved()).toEqual(['snapchat', 'sugar daddy', 'telegram']);
  });

  test('finds words while offering to add what’s typed', async () => {
    receiveInbox(['telegram', 'crypto']);

    const { texts, type, enter } = render();

    type('tele');

    expect(texts()).toEqual(['Hide “tele”', 'telegram']);

    type('Telegram');

    expect(texts()).toEqual(['telegram']);

    await enter();

    expect(saved()).toEqual(['telegram', 'crypto']);
  });

  test('opens on the word it’s asked to find', async () => {
    receiveInbox(['telegram', 'crypto']);

    const { texts, press } = render('crypto');

    expect(texts()).toEqual(['crypto']);

    await press('Clear search');

    expect(texts()).toEqual(['telegram', 'crypto']);
  });

  test('keeps a removed word in place until you leave, to undo it', async () => {
    receiveInbox(['telegram', 'crypto', 'forex']);

    const { texts, press } = render();

    await press('Remove crypto');
    await press('Remove telegram');

    expect(texts()).toEqual(['-telegram', 'Undo', '-crypto', 'Undo', 'forex']);
    expect(saved()).toEqual(['forex']);

    await press('Undo removing crypto');

    expect(texts()).toEqual(['-telegram', 'Undo', 'crypto', 'forex']);
    expect(saved()).toEqual(['crypto', 'forex']);
  });

  test('offers to undo, not to add, a removed word', async () => {
    receiveInbox(['telegram', 'crypto']);

    const { texts, type, press, enter } = render();

    await press('Remove crypto');
    type('crypto');

    expect(texts()).toEqual(['-crypto', 'Undo']);

    await enter();

    expect(texts()).toEqual(['telegram', 'crypto']);
    expect(saved()).toEqual(['crypto', 'telegram']);
  });

  test('crosses out a word it couldn’t save, to try again', async () => {
    receiveInbox(['telegram']);

    const { texts, type, press, enter } = render();

    let respond: (response: Response) => void = () => undefined;

    mockJapi.mockReturnValueOnce(
      new Promise((resolve) => { respond = resolve; }));
    type('crypto');
    await enter();

    expect(texts()).toEqual(['crypto', 'telegram']);

    await act(async () => respond({ ok: false }));

    expect(texts()).toEqual(['-crypto', 'Undo', 'telegram']);
    expect(saved()).toEqual(['telegram']);

    await press('Undo removing crypto');

    expect(texts()).toEqual(['crypto', 'telegram']);
    expect(saved()).toEqual(['crypto', 'telegram']);
  });
});
