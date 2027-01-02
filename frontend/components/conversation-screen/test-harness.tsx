import { AppState, ScrollView } from 'react-native';
import { notify } from '../../events/events';
import { setSkipped } from '../../hide-and-block/hide-and-block';
import { setProspectHint } from '../../navigation/prospect-cache';
import { ConversationScreen } from './conversation-screen';
import { Input } from './input';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const mockChat: {
  hasInboxPanel: boolean
  prospect: Promise<void> | undefined
  draft: Promise<void> | undefined
  history: Record<string, string[] | Promise<string[]>>
  unsent: string[]
  sending: Record<string, Promise<void>>
  receive: ((
    message: { type: string, id: string, mamId: string },
  ) => void) | undefined
} = {
  hasInboxPanel: true,
  prospect: undefined,
  draft: undefined,
  history: {},
  unsent: [],
  sending: {},
  receive: undefined,
};

jest.mock('../../chat/websocket-layer', () => ({}));
jest.mock('../../chat/application-layer/hooks/message', () => {
  const getStatus = (id: string) => {
    if (id in mockChat.sending) return 'sending';

    return mockChat.unsent.includes(id) ? 'not unique' : 'sent';
  };

  const getMessage = (id: string) => id ? {
    status: getStatus(id),
    message: {
      type: 'chat-text',
      mamId: getStatus(id) === 'sent' ? id : undefined,
    },
  } : null;

  return {
    getMessage,
    fetchConversationAndNotify: async (personUuid: string, beforeId = '') => {
      const ids = (await mockChat.history[personUuid + beforeId]) ?? [];

      return {
        messages: ids.map((id) => ({ id, mamId: id })),
        isStart: !(personUuid + ids[0] in mockChat.history),
      };
    },
    onReceiveMessageAndNotify: (callback: typeof mockChat.receive) => {
      mockChat.receive = callback;
      return () => { mockChat.receive = undefined; };
    },
    sendMessageAndNotify: (_: string, { text }: { text: string }) => ({
      id: text,
      status: Promise.resolve(mockChat.sending[text])
        .then(() => getStatus(text)),
    }),
  };
});
jest.mock('../../api/api', () => ({
  api: async (_method: string, endpoint: string) => {
    await mockChat.prospect;

    return {
      ok: true,
      json: {
        person_uuid: endpoint.split('/').pop(),
        name: endpoint.endsWith('/kai') ? 'Kai' : 'Ali',
        is_available: true,
        match_percentage: 80,
      },
    };
  },
  japi: async () => ({ ok: true }),
}));
jest.mock('../../kv-storage/draft-messages', () => ({
  getDraftMessage: async () => {
    await mockChat.draft;

    return 'half-typed';
  },
  setDraftMessage: jest.fn(async () => undefined),
}));
jest.mock('../../kv-storage/session-token', () => ({
  sessionPersonUuid: async () => 'me',
}));
jest.mock('../../notifications/notifications', () => ({}));
jest.mock('../../notifications/mobile', () => ({
  dismissConversationNotificationsOnMobile: () => undefined,
}));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
  useNavigationState: () => true,
}));
jest.mock('../navigation/side-panel', () => ({
  ...jest.requireActual('../navigation/side-panel'),
  useFitsSidePanels: () => mockChat.hasInboxPanel,
}));
jest.mock('../prospect-profile-screen/prospect-profile-screen', () => ({
  ProspectProfilePanel: () => null,
  useProspectProfile: () => ({}),
}));
jest.mock('../inbox-tab', () => ({ InboxPanel: () => null }));
jest.mock('../logo', () => ({}));
jest.mock('../avatar', () => ({ Avatar: () => null }));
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
  await act(async () => renderer.unstable_flushSync(
    () => renderer.update(chatWith(personUuid))));
};

const setOnline = async (isOnline: boolean) => {
  await act(async () => { notify('chat-is-online', isOnline); });
};

const reconnect = async () => {
  await setOnline(false);
  await setOnline(true);
};

const receive = async (...ids: string[]) => {
  await act(async () => ids.forEach((id) =>
    mockChat.receive?.({ type: 'chat-text', id, mamId: id })));
};

const sendText = async (id: string) => {
  await act(async () => { root().findByType(Input).props.onPressSend(id); });
};

const scrollToTop = async (offsets = [50, 0]) => {
  for (const y of offsets) {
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
  mockChat.history[key] = new Promise((resolve) => { respond = resolve; });
  return respond;
};

const delayReceipt = (id: string) => {
  let respond!: () => void;
  mockChat.sending[id] = new Promise((resolve) => { respond = resolve; });
  return () => {
    delete mockChat.sending[id];
    respond();
  };
};

const delay = (request: 'prospect' | 'draft') => {
  let respond!: () => void;
  mockChat[request] = new Promise((resolve) => { respond = resolve; });
  return respond;
};

const root = () => renderer.root;

const text = () => JSON.stringify(renderer.toJSON());

const messages = () => text().match(/\bm\d\b/g) ?? [];

const setUpEachTest = () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Object.assign(AppState, { currentState: 'active' });
    navigation.isFocused.mockReturnValue(true);
    Object.assign(mockChat, {
      hasInboxPanel: true,
      prospect: undefined,
      draft: undefined,
      history: { kai: ['m1', 'm2'], ali: ['m3'] },
      unsent: [],
      sending: {},
    });
    setProspectHint('kai', { personUuid: 'kai', name: 'Kai' });
    setProspectHint('ali', { personUuid: 'ali', name: 'Ali' });
    setSkipped('kai', { isSkipped: false });
    setSkipped('ali', { isSkipped: false });
    notify('inbox', null);
    notify('chat-is-online', true);
  });

  afterEach(async () => {
    await act(async () => renderer.unmount());
  });
};

export {
  act,
  delay,
  delayHistory,
  delayReceipt,
  messages,
  mockChat,
  navigation,
  open,
  receive,
  reconnect,
  root,
  scrollToTop,
  sendText,
  setOnline,
  setUpEachTest,
  switchTo,
  text,
};
