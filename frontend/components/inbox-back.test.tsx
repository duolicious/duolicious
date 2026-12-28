import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { BackHandler, Platform } from 'react-native';
import {
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { InboxTab } from './inbox-tab';
import {
  getInboxSettings,
  resetInboxSettings,
  setInboxSettings,
} from '../chat/application-layer/hooks/conversations';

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

const Tab = createBottomTabNavigator();

const OtherTab = () => null;

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];

let backListeners: BackListener[] = [];

const pressBack = (): Promise<boolean> => act(async () =>
  backListeners.toReversed().some(
    (listener) => listener(new Event('hardwareBackPress'))));

let renderer: ReturnType<typeof create>;

const renderTabs = async () => {
  const ref = createNavigationContainerRef<{ Inbox: undefined, Other: undefined }>();

  await act(async () => {
    renderer = create(
      <NavigationContainer ref={ref}>
        <Tab.Navigator tabBar={() => null}>
          <Tab.Screen name="Inbox" component={InboxTab} />
          <Tab.Screen name="Other" component={OtherTab} />
        </Tab.Navigator>
      </NavigationContainer>
    );
  });

  // Leaves only the listeners which the inbox adds from here on
  backListeners = [];

  return ref;
};

describe('Android’s back button in the inbox', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(
      (_event, listener) => {
        backListeners.push(listener);
        return {
          remove: () => {
            backListeners = backListeners.filter((l) => l !== listener);
          },
        };
      });
  });

  afterEach(() => {
    act(() => {
      renderer.unmount();
      resetInboxSettings();
    });
    jest.restoreAllMocks();
  });

  test.each([
    ['hidden intros', { showHidden: true }],
    ['the archive', { showArchive: true }],
  ])('leaves %s once', async (_name, view) => {
    await renderTabs();
    await act(async () => setInboxSettings(view));

    expect(await pressBack()).toBe(true);

    expect(getInboxSettings()).toMatchObject({ showHidden: false, showArchive: false });
    expect(await pressBack()).toBe(false);
  });

  test('is left alone while another tab is open', async () => {
    const ref = await renderTabs();
    await act(async () => setInboxSettings({ showHidden: true }));

    await act(async () => ref.navigate('Other'));
    expect(await pressBack()).toBe(false);

    await act(async () => ref.navigate('Inbox'));
    expect(await pressBack()).toBe(true);
  });

  test('is left alone on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await renderTabs();
    await act(async () => setInboxSettings({ showHidden: true }));

    expect(await pressBack()).toBe(false);
  });
});
