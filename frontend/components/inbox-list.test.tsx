import { afterEach, expect, jest, test } from '@jest/globals';
import * as Reanimated from 'react-native-reanimated';
import { InboxList } from './inbox-tab';
import { Pressable } from './pressable';
import { notify } from '../events/events';
import { resetInboxSettings } from '../chat/application-layer/hooks/conversations';
import { delay } from '../util/util';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('./avatar', () => ({ Avatar: () => null }));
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
jest.mock('./logo/logo-activity-indicator', () => ({ LogoActivityIndicator: () => null }));
jest.mock('./search-filter-screen', () => ({ SearchFilterScreen: () => null }));
jest.mock('./inbox-search-filter-panel', () => ({ InboxSearchFilterPanel: () => null }));
jest.mock('./inbox-filter-menu', () => ({ openInboxFilterMenu: jest.fn() }));

const NO_CONVERSATIONS = { conversations: [], conversationsMap: {} };

const BUTTON_POSITIONS = [100, 200, 300, 400];

let renderer: ReturnType<typeof create>;

afterEach(() => {
  act(() => {
    renderer.unmount();
    resetInboxSettings();
    notify('inbox', null);
  });
  jest.restoreAllMocks();
});

test.each([
  ['Chats', 1],
  ['Latest First', 3],
])('the selector slides straight to “%s”', async (_label, pressedIndex) => {
  notify('inbox', {
    chats: NO_CONVERSATIONS,
    intros: NO_CONVERSATIONS,
    archive: NO_CONVERSATIONS,
  });

  await act(async () => {
    renderer = create(<InboxList onEditHiddenWords={() => {}} />);
  });

  const buttons = renderer.root.findAllByType(Pressable);

  await act(async () => BUTTON_POSITIONS.forEach((x, i) =>
    buttons[i].props.onLayout({ nativeEvent: { layout: { x, width: 50 } } })));

  const withTiming = jest.spyOn(Reanimated, 'withTiming');

  await act(async () => {
    buttons[pressedIndex].props.onPress();
    await delay(300);
  });

  const positions = withTiming.mock.calls
    .map(([value]) => value)
    .filter((value) => BUTTON_POSITIONS.some((x) => x === value));

  expect(positions).toEqual([BUTTON_POSITIONS[pressedIndex]]);
});
