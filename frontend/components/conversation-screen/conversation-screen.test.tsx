import { AppState, ScrollView } from 'react-native';
import { removeConversation } from '../../chat/application-layer';
import { notify } from '../../events/events';
import {
  deleteConversation,
  postSkipped,
  setSkipped,
} from '../../hide-and-block/hide-and-block';
import { setProspectHint } from '../../navigation/prospect-cache';
import { ButtonWithCenteredText } from '../button/centered-text';
import { ConversationScreen } from './conversation-screen';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

let mockHasInboxPanel = true;
let mockIsAvailable = true;
let mockHistory: Record<string, string[] | Promise<string[]>> = {};
let mockUnsent: string[] = [];
let mockReceive: ((message: { type: string, id: string }) => void) | undefined;
const mockNotifyIconToast = jest.fn();

jest.mock('../../chat/websocket-layer', () => ({}));
jest.mock('../../chat/application-layer/hooks/message', () => {
  const getMessage = (id: string) => id ? {
    status: mockUnsent.includes(id) ? 'not unique' : 'sent',
    message: { type: 'chat-text', mamId: mockUnsent.includes(id) ? '' : id },
  } : null;

  return {
    getMessage,
    useMessage: getMessage,
    fetchConversationAndNotify: async (personUuid: string, beforeId = '') =>
      (await mockHistory[personUuid + beforeId]) ?? [],
    onReceiveMessageAndNotify: (callback: typeof mockReceive) => {
      mockReceive = callback;
      return () => { mockReceive = undefined; };
    },
  };
});
jest.mock('../../api/api', () => ({
  api: async (_method: string, endpoint: string) => ({
    ok: true,
    json: {
      person_uuid: endpoint.split('/').pop(),
      name: endpoint.endsWith('/kai') ? 'Kai' : 'Ali',
      is_available: mockIsAvailable,
    },
  }),
  japi: async () => ({ ok: true }),
}));
jest.mock('../../kv-storage/draft-messages', () => ({
  getDraftMessage: async () => 'half-typed',
  setDraftMessage: jest.fn(async () => undefined),
}));
jest.mock('../../kv-storage/session-token', () => ({
  sessionPersonUuid: async () => 'me',
}));
jest.mock('../../notifications/notifications', () => ({}));
jest.mock('../../notifications/mobile', () => ({
  dismissConversationNotificationsOnMobile: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useNavigationState: () => true,
}));
jest.mock('../navigation/side-panel', () => ({
  ...jest.requireActual('../navigation/side-panel'),
  useFitsSidePanels: () => mockHasInboxPanel,
}));
jest.mock('../prospect-profile-screen/prospect-profile-screen', () => ({
  ProspectProfilePanel: () => null,
  useProspectProfile: () => ({}),
}));
jest.mock('../inbox-tab', () => ({ InboxPanel: () => null }));
jest.mock('../toast', () => ({
  notifyIconToast: (text: string) => mockNotifyIconToast(text),
}));
jest.mock('../logo', () => ({}));
jest.mock('./input', () => ({
  Input: ({ initialValue }: { initialValue: string }) =>
    `composer: ${initialValue}`,
}));
jest.mock('./chat-message', () => ({
  ChatMessage: ({ messageId }: { messageId: string }) => messageId,
  TypingIndicator: () => null,
}));

const navigation = {
  setOptions: jest.fn(),
  isFocused: jest.fn(),
  popToTop: jest.fn(() => { navigation.isFocused.mockReturnValue(false); }),
};

const chatWith = (personUuid: string) =>
  <ConversationScreen
    navigation={navigation as never}
    route={{ key: 'chat', params: { personUuid } } as never}
  />;

let renderer: ReturnType<typeof create>;

const open = async () => {
  await act(async () => { renderer = create(chatWith('kai')); });
};

const switchTo = async (personUuid: string) => {
  await act(async () => { renderer.update(chatWith(personUuid)); });
};

const reconnect = async () => {
  await act(async () => { notify('chat-is-online', false); });
  await act(async () => { notify('chat-is-online', true); });
};

const scrollToTop = async () => {
  for (const y of [50, 0]) {
    await act(async () => {
      renderer.root.findByType(ScrollView).props.onScroll({
        nativeEvent: {
          contentOffset: { y },
          contentSize: { height: 500 },
          layoutMeasurement: { height: 100 },
        },
      });
    });
  }
};

const delayHistory = (key: string) => {
  let respond!: (messageIds: string[]) => void;
  mockHistory[key] = new Promise((resolve) => { respond = resolve; });
  return respond;
};

const text = () => JSON.stringify(renderer.toJSON());

const messages = () => text().match(/\bm\d\b/g) ?? [];

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  Object.assign(AppState, { currentState: 'active' });
  navigation.isFocused.mockReturnValue(true);
  mockHasInboxPanel = true;
  mockIsAvailable = true;
  mockHistory = { kai: ['m1', 'm2'], ali: ['m3'] };
  mockUnsent = [];
  setProspectHint('ali', { personUuid: 'ali', name: 'Ali' });
  setSkipped('kai', { isSkipped: false });
  notify('inbox', null);
  notify('chat-is-online', true);
});

afterEach(async () => {
  await act(async () => renderer.unmount());
});

describe('loading a conversation', () => {
  test('keeps messages that arrive meanwhile', async () => {
    const respond = delayHistory('kai');
    await open();

    await act(async () => ['m2', 'm3', 'm4'].forEach((id) =>
      mockReceive?.({ type: 'chat-text', id })));
    await act(async () => respond(['m1', 'm2']));

    expect(messages()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  test('again keeps the older messages that were loaded', async () => {
    await open();
    mockHistory.kaim1 = ['m0'];
    await scrollToTop();
    await reconnect();

    expect(messages()).toEqual(['m0', 'm1', 'm2']);
  });

  test('again adds messages that were missed', async () => {
    await open();
    await act(async () => mockReceive?.({ type: 'chat-text', id: 'm4' }));
    mockHistory.kai = ['m1', 'm2', 'm3', 'm4'];
    await reconnect();

    expect(messages()).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  test('again keeps messages that are delivered meanwhile', async () => {
    mockUnsent = ['m2'];
    await open();
    const respond = delayHistory('kai');
    await reconnect();
    mockUnsent = [];
    await act(async () => respond(['m1', 'm3']));

    expect(messages()).toEqual(['m1', 'm3', 'm2']);
  });

  test('again never puts older messages last', async () => {
    await open();
    const respond = delayHistory('kai');
    await reconnect();
    mockHistory.kaim1 = ['m0'];
    await scrollToTop();
    await act(async () => respond(['m1', 'm2', 'm3']));

    expect(messages()).toEqual(['m1', 'm2', 'm3']);
  });

  test.each([
    [['m0']],
    [[]],
  ])('again leaves no gap if %j arrives as an older page meanwhile', async (older) => {
    await open();
    const respond = delayHistory('kai');
    const respondOlder = delayHistory('kaim1');
    await reconnect();
    await scrollToTop();
    await act(async () => {
      respond(['m2', 'm3']);
      respondOlder(older);
    });
    mockHistory.kaim2 = ['m1'];
    await scrollToTop();

    expect(messages()).toEqual(['m1', 'm2', 'm3']);
  });

  test('finds older messages even if the first one was refused', async () => {
    mockUnsent = ['m1'];
    await open();
    mockHistory.kaim2 = ['m0'];
    await scrollToTop();

    expect(messages()).toEqual(['m0', 'm1', 'm2']);
  });

  test('has no effect after switching chats', async () => {
    const respond = delayHistory('kai');
    await open();

    await switchTo('ali');
    await act(async () => respond(['m1']));

    expect(messages()).toEqual(['m3']);
  });

  test('ignores what the previous person writes while switching chats', async () => {
    await open();

    navigation.setOptions.mockImplementationOnce(() =>
      mockReceive?.({ type: 'chat-text', id: 'm4' }));
    await switchTo('ali');

    expect(messages()).toEqual(['m3']);
  });
});

describe('deleting a conversation that’s open', () => {
  test('replaces it with a notice beside the inbox until the skip is undone', async () => {
    await open();
    expect(text()).toMatch(/m1.*m2.*half-typed/);

    await act(() => postSkipped('kai', true, { alsoDelete: true }));

    expect(text()).toMatch(/Conversation deleted.*You skipped Kai/);
    expect(text()).not.toMatch(/m1|m2|composer/);
    expect(navigation.popToTop).not.toHaveBeenCalled();

    const [undoSkip] = renderer.root.findAllByType(ButtonWithCenteredText);
    await act(() => undoSkip.props.onPress());

    expect(text()).not.toMatch(/Conversation deleted|half-typed/);
    expect(text()).toContain('composer');
  });

  test('thanks for the report even if it turns out they were skipped already', async () => {
    await open();
    await act(async () => setSkipped('kai', { isSkipped: true }));

    await act(() =>
      postSkipped('kai', true, { reportReason: 'rude', alsoDelete: true }));

    expect(text()).toMatch(/Conversation deleted.*Thanks for telling us/);
  });

  test('leaves the chat on phones', async () => {
    mockHasInboxPanel = false;
    await open();

    await act(() =>
      postSkipped('kai', true, { reportReason: 'rude', alsoDelete: true }));

    expect(mockNotifyIconToast.mock.calls)
      .toEqual([['Conversation deleted, Kai reported']]);
    expect(navigation.popToTop).toHaveBeenCalledTimes(1);
  });

  test('empties a chat that’s behind another screen', async () => {
    mockHasInboxPanel = false;
    navigation.isFocused.mockReturnValue(false);
    await open();

    await act(() => deleteConversation('kai'));

    expect(messages()).toEqual([]);
    expect(mockNotifyIconToast).not.toHaveBeenCalled();
    expect(navigation.popToTop).not.toHaveBeenCalled();
  });

  test('leaves other people’s chats alone', async () => {
    mockHistory.ali = [];
    await open();
    const before = text();

    await act(() => deleteConversation('ali'));
    expect(text()).toBe(before);

    await act(() => deleteConversation('kai'));
    navigation.setOptions.mockImplementationOnce(() =>
      removeConversation({ personUuid: 'kai' }));
    await switchTo('ali');
    expect(text()).not.toContain('Conversation deleted');
  });

  test('a message loaded after a reconnect replaces the notice', async () => {
    await open();
    await act(() => deleteConversation('kai'));
    expect(text()).toContain('Conversation deleted');
    expect(text()).not.toContain('composer');

    mockHistory.kai = ['m4'];
    await reconnect();

    expect(text()).toMatch(/m4.*composer/);
    expect(text()).not.toContain('Conversation deleted');
  });

  test.each([
    ['', []],
    [', after which Kai writes,', ['m4']],
  ])('on another device%s keeps only unsent messages here', async (_, history) => {
    await open();

    mockHistory.kai = history;
    mockUnsent = ['m2'];
    await reconnect();

    expect(messages()).toEqual([...history, 'm2']);
  });

  test('keeps messages that reach the server after it', async () => {
    await open();
    const respond = delayHistory('kai');
    await reconnect();

    await act(() => deleteConversation('kai'));
    await act(async () => respond(['m2']));

    expect(messages()).toEqual(['m2']);
  });

  test('drops pages that were still loading', async () => {
    await open();
    const respond = delayHistory('kaim1');
    await scrollToTop();

    await act(() => deleteConversation('kai'));
    await act(async () => respond(['m0']));

    expect(messages()).toEqual([]);
  });

  test('doesn’t stop the next chat from loading older messages', async () => {
    await open();
    await scrollToTop();
    await act(() => deleteConversation('kai'));
    await scrollToTop();

    mockHistory.alim3 = ['m2'];
    await switchTo('ali');
    await scrollToTop();

    expect(messages()).toEqual(['m2', 'm3']);
  });

  test.each([
    ['an empty chat that’s in the inbox', true, [], [], { kai: {} }],
    ['a chat that isn’t in the inbox', true, ['m1'], [], {}],
    ['a chat whose only message was refused', false, ['m1'], ['m1'], {}],
  ])('for %s, is offered: %s', async (
    _, isOffered, messageIds, unsent, conversationsMap,
  ) => {
    mockIsAvailable = false;
    mockHistory.kai = messageIds;
    mockUnsent = unsent;
    const none = { conversationsMap: {} };
    notify('inbox', { chats: { conversationsMap }, intros: none, archive: none });

    await open();

    expect(text().includes('"Delete"')).toBe(isOffered);
  });
});
