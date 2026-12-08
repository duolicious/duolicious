import { AppState, NativeEventSubscription } from 'react-native';

let subscription: NativeEventSubscription | undefined;

const onNextReturn = (callback: () => void) => {
  subscription?.remove();
  subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    subscription?.remove();
    callback();
  });
};

const cancelOnNextReturn = () => subscription?.remove();

export {
  cancelOnNextReturn,
  onNextReturn,
};
