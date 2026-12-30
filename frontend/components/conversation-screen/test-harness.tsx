import { AppState, AppStateStatus, ScrollView } from 'react-native';
import { notify } from '../../events/events';
import { setSkipped } from '../../hide-and-block/hide-and-block';
import { setProspectHint } from '../../navigation/prospect-cache';
import { ConversationScreen } from './conversation-screen';
import { Input } from './input';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const mockChat: {
  hasInboxPanel: boolean
  isAvailable: boolean
  prospect: Promise<void> | undefined
  history: Record<string, string[] | Promise<string[]>>
  unsent: string[]
  own: string[]
  receive: ((message: { type: string, id: string }) => void) | undefined
} = {
  hasInboxPanel: true,
  isAvailable: true,
  prospect: undefined,
  history: {},
  unsent: [],
  own: [],
  receive: undefined,
};

jest.mock('../../chat/websocket-layer', () => ({}));
jest.mock('../../chat/application-layer/hooks/message', () => {
  const getMessage = (id: string) => id ? {
    status: mockChat.unsent.includes(id) ? 'not unique' : 'sent',
    message: {
      type: 'chat-text',
      mamId: mockChat.unsent.includes(id) ? undefined : id,
      fromCurrentUser: mockChat.own.includes(id),
      timestamp: new Date(0),
    },
  } : null;

  return {
    getMessage,
    messageEventKey: (id: string) => id,
    fetchConversationAndNotify: async (personUuid: string, beforeId = '') =>
      (await mockChat.history[personUuid + beforeId]) ?? [],
    onReceiveMessageAndNotify: (callback: typeof mockChat.receive) => {
      mockChat.receive = callback;
      return () => { mockChat.receive = undefined; };
    },
    sendMessageAndNotify: (
      _: string,
      { text, audioBase64 }: { text?: string, audioBase64?: string },
    ) => ({ id: text ?? audioBase64, status: Promise.resolve('sent') }),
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
        is_available: mockChat.isAvailable,
        match_percentage: 80,
      },
    };
  },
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
  await act(async () => { renderer.update(chatWith(personUuid)); });
};

const disconnect = async () => {
  await act(async () => { notify('chat-is-online', false); });
};

const connect = async () => {
  await act(async () => { notify('chat-is-online', true); });
};

const reconnect = async () => {
  await disconnect();
  await connect();
};

const setAppState = async (state: AppStateStatus) => {
  await act(async () => jest.mocked(AppState.addEventListener).mock.calls
    .forEach(([, listener]) => listener(state)));
};

const receive = async (...ids: string[]) => {
  await act(async () => ids.forEach((id) =>
    mockChat.receive?.({ type: 'chat-text', id })));
};

const sendText = async (id: string) => {
  await act(async () => root().findByType(Input).props.onPressSend(id));
};

const sendVoice = async (id: string) => {
  await act(async () => root().findByType(Input).props.onAudioComplete(id));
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
  mockChat.history[key] = new Promise((resolve) => { respond = resolve; });
  return respond;
};

const delayProspect = () => {
  let respond!: () => void;
  mockChat.prospect = new Promise((resolve) => { respond = resolve; });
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
      isAvailable: true,
      prospect: undefined,
      history: { kai: ['m1', 'm2'], ali: ['m3'] },
      unsent: [],
      own: [],
    });
    setProspectHint('kai', { personUuid: 'kai', name: 'Kai' });
    setProspectHint('ali', { personUuid: 'ali', name: 'Ali' });
    setSkipped('kai', { isSkipped: false });
    notify('inbox', null);
    notify('chat-is-online', true);
  });

  afterEach(async () => {
    await act(async () => renderer.unmount());
  });
};

export {
  act,
  connect,
  delayHistory,
  delayProspect,
  disconnect,
  messages,
  mockChat,
  navigation,
  open,
  receive,
  reconnect,
  root,
  scrollToTop,
  sendText,
  sendVoice,
  setAppState,
  setUpEachTest,
  switchTo,
  text,
};
