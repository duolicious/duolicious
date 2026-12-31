import { describe, expect, jest, test } from '@jest/globals';
import { AppState, AppStateStatus, Platform } from 'react-native';

type State = { isConnected: boolean };

const mockPhone = {
  isConnected: true,
  report: (_: State) => {},
};

jest.mock('expo-network', () => ({
  addNetworkStateListener: (listener: (state: State) => void) => {
    mockPhone.report = listener;
  },
  getNetworkStateAsync: async () => ({ isConnected: mockPhone.isConnected }),
}));

const defineProperty = (target: object, key: string, value: unknown): void => {
  Object.defineProperty(target, key, { configurable: true, value });
};

jest.useFakeTimers();

const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const openApp = async (os: typeof Platform.OS, startsConnected = true) => {
  const changeHandlers: ((state: AppStateStatus) => void)[] = [];
  const events: string[] = [];

  jest.resetModules();
  jest.clearAllTimers();
  mockPhone.isConnected = startsConnected;

  defineProperty(Platform, 'OS', os);
  defineProperty(AppState, 'currentState', 'active');

  jest.spyOn(AppState, 'addEventListener').mockImplementation(
    (type, handler) => {
      if (type === 'change') {
        changeHandlers.push(handler);
      }
      return { remove: () => {} };
    }
  );

  /* eslint-disable @typescript-eslint/no-require-imports */
  const { listen } = require('../events/events');
  const network = require('./network');
  /* eslint-enable @typescript-eslint/no-require-imports */

  listen(
    network.EV_NETWORK_IS_ONLINE,
    (isOnline: boolean) => events.push(isOnline ? 'online' : 'offline'),
  );
  listen(
    network.EV_NETWORK_CAME_ONLINE,
    (cameOnline: boolean) => cameOnline && events.push('came online'),
  );

  const setAppState = (state: AppStateStatus) => {
    defineProperty(AppState, 'currentState', state);
    changeHandlers.forEach((handler) => handler(state));
  };

  setAppState('active');
  await wait(0);

  return {
    leave: () => {
      events.length = 0;
      setAppState('background');
    },
    comeBack: async () => {
      setAppState('active');
      await wait(0);
    },
    setNetwork: (isConnected: boolean) => {
      mockPhone.isConnected = isConnected;
      mockPhone.report({ isConnected });
    },
    takeEvents: () => events.splice(0),
  };
};

test.each(['web', 'ios', 'android'] as const)(
  'opening the app on %s without a network counts as offline',
  async (os) => {
    const { takeEvents } = await openApp(os, false);

    expect(takeEvents()).toContain('offline');
  }
);

test.each(['web', 'ios'] as const)(
  '%s keeps going by what the phone reports while the app is away',
  async (os) => {
    const { comeBack, leave, takeEvents } = await openApp(os);

    leave();
    mockPhone.report({ isConnected: false });
    await wait(5000);
    expect(takeEvents()).toEqual(['offline']);

    mockPhone.report({ isConnected: true });
    expect(takeEvents()).toEqual(['online', 'came online']);

    mockPhone.report({ isConnected: true });
    expect(takeEvents()).toEqual(['online']);

    await comeBack();
    await wait(5000);
    expect(takeEvents()).toEqual([]);
  }
);

describe('on Android', () => {
  test('a network blocked while the app is away doesn’t count as lost', async () => {
    const { comeBack, leave, setNetwork, takeEvents } = await openApp('android');

    leave();
    setNetwork(true);
    setNetwork(false);
    mockPhone.isConnected = true;
    await comeBack();
    await wait(5000);

    expect(takeEvents()).not.toContain('offline');
  });

  test('a network unblocked late doesn’t count as lost', async () => {
    const { comeBack, leave, takeEvents } = await openApp('android');

    await wait(3000);
    leave();
    mockPhone.isConnected = false;
    await comeBack();
    await wait(500);
    mockPhone.report({ isConnected: false });
    await wait(500);
    expect(takeEvents()).toEqual([]);

    mockPhone.isConnected = true;
    await wait(1200);
    expect(takeEvents()).toEqual(['online', 'came online']);

    await wait(10000);
    expect(takeEvents()).toEqual(['online', 'came online']);
  });

  test('a recheck left over from before returning doesn’t count', async () => {
    const { comeBack, leave, setNetwork, takeEvents } = await openApp('android');

    leave();
    setNetwork(false);
    jest.advanceTimersByTime(2099);
    const isBack = comeBack();
    jest.advanceTimersByTime(1);
    await isBack;

    expect(takeEvents()).toEqual([]);
  });

  test('a network unblocked very late is noticed', async () => {
    const { comeBack, leave, takeEvents } = await openApp('android');

    await wait(3000);
    leave();
    mockPhone.isConnected = false;
    await comeBack();
    await wait(10000);
    expect(new Set(takeEvents())).toEqual(new Set(['offline']));

    mockPhone.isConnected = true;
    await wait(3000);
    expect(takeEvents()).toContain('came online');
  });

  test('a network regained while the app is away is noticed at once', async () => {
    const { leave, setNetwork, takeEvents } = await openApp('android');

    leave();
    setNetwork(false);
    setNetwork(true);

    expect(takeEvents()).toEqual(['online', 'came online']);
  });

  test('a network lost while the app is away is noticed soon after returning', async () => {
    const { comeBack, leave, setNetwork, takeEvents } = await openApp('android');

    await wait(3000);
    leave();
    setNetwork(false);
    await comeBack();
    await wait(3000);

    expect(takeEvents()).toContain('offline');
  });

  test('a network lost just after returning is noticed at once', async () => {
    const { comeBack, leave, takeEvents } = await openApp('android');

    leave();
    await comeBack();
    await wait(2000);
    mockPhone.report({ isConnected: false });
    expect(takeEvents()).toContain('offline');

    await wait(200);
    mockPhone.isConnected = false;
    await wait(3000);
    expect(takeEvents()).toEqual(['offline']);
  });

  test('a lost network that still counts as connected for a moment is noticed', async () => {
    const { comeBack, leave, takeEvents } = await openApp('android');

    leave();
    mockPhone.report({ isConnected: false });
    await comeBack();
    mockPhone.isConnected = false;
    await wait(3000);

    expect(takeEvents()).toContain('offline');
  });

  test('coming online is announced once more when a failed host lookup is forgotten', async () => {
    const { comeBack, leave, setNetwork, takeEvents } = await openApp('android');

    leave();
    await comeBack();
    expect(takeEvents()).toContain('came online');

    await wait(1000);
    setNetwork(true);
    await wait(1000);
    expect(takeEvents()).toEqual(['online']);

    await wait(200);
    expect(takeEvents()).toContain('came online');

    setNetwork(true);
    await wait(10000);
    expect(takeEvents()).toEqual(['online']);
  });
});
