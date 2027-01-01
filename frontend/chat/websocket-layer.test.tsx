import { jest } from '@jest/globals';
import { AppState, AppStateStatus, Platform } from 'react-native';

// React Native stops dispatching JS timers while the app is backgrounded, so
// the connection has to be closed synchronously from the app-state handler.
// The test which pins that down never advances timers before asserting that the
// socket was closed, which is exactly what a deferred close would need.

type ChangeHandler = (state: AppStateStatus) => void;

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

const pong = JSON.stringify({
  duo_pong: { '@preferred_interval': '10000', '@preferred_timeout': '5000' },
});

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;

  readyState = 0;
  closeCalls = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor() {
    FakeWebSocket.instances.push(this);
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  close(): void {
    this.closeCalls++;
    this.readyState = 2;
  }

  send(): void {
    this.onmessage?.({ data: pong });
  }
}

const defineProperty = (target: object, key: string, value: unknown): void => {
  Object.defineProperty(target, key, { configurable: true, value });
};

describe.each(['ios', 'android', 'web'] as const)('chat websocket app-state handling on %s', (os) => {
  const testOnPhones = os === 'web' ? test.skip : test;

  let changeHandlers: ChangeHandler[] = [];
  let connectionsAtStart = 0;

  const setAppState = (state: AppStateStatus): void => {
    defineProperty(AppState, 'currentState', state);
    changeHandlers.forEach((handler) => handler(state));
  };

  const setNetwork = (isConnected: boolean): void => {
    mockPhone.isConnected = isConnected;
    mockPhone.report({ isConnected });
  };

  const currentSocket = (): FakeWebSocket => {
    const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    if (!socket) {
      throw new Error('No websocket was created');
    }
    return socket;
  };

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();

    FakeWebSocket.instances = [];
    changeHandlers = [];
    mockPhone.isConnected = true;

    Object.assign(globalThis, { WebSocket: FakeWebSocket });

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

    // The module connects and registers its app-state listener on import, so
    // it has to be required after the mocks above are in place. `require` is
    // deliberate: `jest.resetModules()` operates on the CommonJS cache, which
    // a hoisted `import` would bypass.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('./websocket-layer');
    connectionsAtStart = FakeWebSocket.instances.length;
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('connects at start without waiting for the phone’s first answer', () => {
    expect(connectionsAtStart).toBe(1);
  });

  test('closes the connection as soon as the app is backgrounded, except on the web', () => {
    const socket = currentSocket();

    setAppState('background');

    expect(socket.closeCalls).toBe(os === 'web' ? 0 : 1);
  });

  testOnPhones('closes a connection which opens after the app is backgrounded', () => {
    const socket = currentSocket();

    setAppState('background');
    socket.readyState = FakeWebSocket.OPEN;
    socket.onopen?.();

    expect(socket.readyState).not.toBe(FakeWebSocket.OPEN);
  });

  test('keeps the connection through a transient inactive state', () => {
    const socket = currentSocket();

    setAppState('inactive');
    jest.advanceTimersByTime(6000);
    setAppState('active');
    jest.advanceTimersByTime(6000);

    expect(socket.closeCalls).toBe(0);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  test('replaces a connection which closed during a transient inactive state', async () => {
    setAppState('inactive');
    currentSocket().onclose?.();
    await jest.advanceTimersByTimeAsync(6000);
    setAppState('active');
    await jest.advanceTimersByTimeAsync(0);

    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  test('does not reconnect while the app stays backgrounded, except on the web', () => {
    setAppState('background');
    setNetwork(false);
    setNetwork(true);
    jest.advanceTimersByTime(6000);

    expect(FakeWebSocket.instances).toHaveLength(os === 'web' ? 2 : 1);
  });

  test('does not try to connect while the phone is offline', async () => {
    setNetwork(false);
    expect(currentSocket().closeCalls).toBe(1);

    await jest.advanceTimersByTimeAsync(60000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  testOnPhones('reconnects once when the app becomes active again', async () => {
    const firstSocket = currentSocket();

    setAppState('background');
    setAppState('active');
    await jest.advanceTimersByTimeAsync(0);
    expect(FakeWebSocket.instances).toHaveLength(2);

    firstSocket.onclose?.();
    currentSocket().open();
    await jest.advanceTimersByTimeAsync(5000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(currentSocket().closeCalls).toBe(0);
  });

  test.each([
    ['drops', () => os === 'web' ? setNetwork(false) : setAppState('background')],
    ['loses', () => currentSocket().onclose?.()],
  ])('tells the rest of the app when it %s a connection', (_, end) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { listen } = require('../events/events');
    const onClose = jest.fn();
    listen('chat-ws-close', onClose);

    end();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  testOnPhones('only waits to reconnect while Android still blocks the network', async () => {
    setAppState('background');
    mockPhone.isConnected = false;
    setAppState('active');
    await jest.advanceTimersByTimeAsync(1000);
    expect(FakeWebSocket.instances).toHaveLength(os === 'android' ? 1 : 2);

    mockPhone.isConnected = true;
    await jest.advanceTimersByTimeAsync(5000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  test('forgets earlier failed attempts once the network comes back', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.99);

    for (let seconds = 0; seconds < 60; seconds++) {
      currentSocket().onclose?.();
      jest.advanceTimersByTime(1000);
    }

    FakeWebSocket.instances = [currentSocket()];

    setNetwork(false);
    setNetwork(true);
    currentSocket().onclose?.();
    jest.advanceTimersByTime(2000);

    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  test('coming back to the app doesn’t postpone the next attempt', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    currentSocket().onclose?.();
    setAppState('background');
    setAppState('active');
    await jest.advanceTimersByTimeAsync(0);
    currentSocket().onclose?.();
    await jest.advanceTimersByTimeAsync(1000);

    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  test('tries ever less often while the server is down', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.99);
    setAppState('active');

    for (let seconds = 0; seconds < 600; seconds++) {
      currentSocket().onclose?.();
      setNetwork(true);
      await jest.advanceTimersByTimeAsync(1000);
    }

    expect(FakeWebSocket.instances.length).toBeGreaterThan(20);
    expect(FakeWebSocket.instances.length).toBeLessThan(30);
  });

  test('replaces the pending retry once the network comes back', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    setNetwork(false);
    jest.advanceTimersByTime(300);
    setNetwork(true);
    expect(FakeWebSocket.instances).toHaveLength(2);

    currentSocket().onclose?.();
    jest.advanceTimersByTime(300);
    setNetwork(false);
    setNetwork(true);
    currentSocket().onclose?.();
    jest.advanceTimersByTime(900);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  test('returning to the app again and again doesn’t add retries', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.99);

    for (let returns = 0; returns < 10; returns++) {
      currentSocket().onclose?.();
      setAppState('background');
      setAppState('active');
      await jest.advanceTimersByTimeAsync(100);
    }

    FakeWebSocket.instances = [currentSocket()];

    for (let tenths = 0; tenths < 400; tenths++) {
      currentSocket().onclose?.();
      await jest.advanceTimersByTimeAsync(100);
    }

    expect(FakeWebSocket.instances.length).toBeLessThan(10);
  });

  test('keeps a connection which is slow to open', async () => {
    await jest.advanceTimersByTimeAsync(5000);
    setNetwork(false);
    setNetwork(true);
    await jest.advanceTimersByTimeAsync(0);
    const socket = currentSocket();

    await jest.advanceTimersByTimeAsync(19000);
    socket.open();
    await jest.advanceTimersByTimeAsync(40000);

    expect(socket.closeCalls).toBe(0);
  });

  test('replaces a connection which never opens', async () => {
    const socket = currentSocket();

    await jest.advanceTimersByTimeAsync(23000);

    expect(socket.closeCalls).toBe(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  test('replaces a connection which doesn’t answer a ping', async () => {
    const socket = currentSocket();
    jest.spyOn(FakeWebSocket.prototype, 'send').mockReturnValue();

    await jest.advanceTimersByTimeAsync(11000);
    socket.open();
    await jest.advanceTimersByTimeAsync(17000);
    expect(socket.closeCalls).toBe(0);

    await jest.advanceTimersByTimeAsync(5000);
    expect(socket.closeCalls).toBe(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  test('replaces a connection which is stuck closing', async () => {
    const socket = currentSocket();

    socket.open();
    socket.close();
    await jest.advanceTimersByTimeAsync(13000);

    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  test.each([
    ['didn’t answer a ping', () => currentSocket().open()],
    ['never opened', () => {}],
  ])('keeps a connection after one which %s', async (_, start) => {
    jest.spyOn(FakeWebSocket.prototype, 'send').mockReturnValue();
    start();
    await jest.advanceTimersByTimeAsync(11000);
    currentSocket().onclose?.();
    await jest.advanceTimersByTimeAsync(3000);
    currentSocket().open();
    await jest.advanceTimersByTimeAsync(9000);

    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(currentSocket().closeCalls).toBe(0);
  });
});
