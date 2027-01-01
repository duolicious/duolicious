import { AppState, AppStateStatus, Platform } from 'react-native';
import {
  NetworkStateEvent,
  addNetworkStateListener,
  getNetworkStateAsync,
} from 'expo-network';
import { notify } from '../events/events';

const EV_NETWORK_CAME_ONLINE = 'network-came-online';
const EV_NETWORK_IS_ONLINE = 'network-is-online';

const recheckDelayMs = 2100;

let wasConnected = true;
let mayBeBlocked = false;
let recheckTimeout: ReturnType<typeof setTimeout> | undefined;

const isNetworkConnected = (): boolean => wasConnected;

const onChangeIsConnected = (isConnected: boolean, isRecheck = false): void => {
  const isSettled = isConnected && wasConnected;

  wasConnected = isConnected;

  if (isConnected && AppState.currentState === 'active') {
    mayBeBlocked = false;
  }

  if (!isConnected && mayBeBlocked) {
    return;
  }

  if (!isSettled && Platform.OS === 'android') {
    recheckLater();
  }

  notify<boolean>(EV_NETWORK_IS_ONLINE, isConnected);

  if (isConnected && (!isSettled || isRecheck)) {
    notify<boolean>(EV_NETWORK_CAME_ONLINE, true);
  }
};

const readNetworkState = (isRecheck = false) => getNetworkStateAsync().then(
  (state) => {
    if (state) {
      onChangeIsConnected(state.isConnected === true, isRecheck);
    }
  }
);

const recheckLater = (): void => {
  clearTimeout(recheckTimeout);
  recheckTimeout = setTimeout(() => {
    mayBeBlocked = false;
    readNetworkState(true);
  }, recheckDelayMs);
};

const onChangeAppState = (state: AppStateStatus): void => {
  if (state === 'background') {
    mayBeBlocked = true;
    return;
  }

  wasConnected = false;
  readNetworkState();
  recheckLater();
};

addNetworkStateListener(
  (state: NetworkStateEvent) => onChangeIsConnected(state.isConnected === true)
);

if (Platform.OS === 'android') {
  AppState.addEventListener('change', onChangeAppState);
}

readNetworkState();

export {
  EV_NETWORK_CAME_ONLINE,
  EV_NETWORK_IS_ONLINE,
  isNetworkConnected,
};
