import { AppRegistry } from 'react-native';
import { LivenessMessage, LivenessViewProps } from './liveness-session';
import { AgeCheckMessage, AgeCheckViewProps } from './age-check-session';

declare global {
  interface Window {
    duoLiveness?: Omit<LivenessViewProps, 'onMessage'>
    duoAgeCheck?: Omit<AgeCheckViewProps, 'onMessage'>
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

const postMessage = (message: LivenessMessage | AgeCheckMessage) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));

const mountLivenessPage = async (root: HTMLElement) => {
  const ageCheck = window.duoAgeCheck;
  const liveness = window.duoLiveness;

  if (ageCheck) {
    const { KidAgeCheck } = await import('./kid-age-check');
    root.style.display = 'flex';
    root.style.minHeight = '100vh';
    AppRegistry.registerComponent('age-check', () => KidAgeCheck);
    AppRegistry.runApplication('age-check', {
      rootTag: root,
      initialProps: { ...ageCheck, onMessage: postMessage },
    });
    return;
  }

  if (liveness) {
    const { startFaceCheck } = await import('./face-check');
    startFaceCheck(root, liveness, postMessage);
  }
};

export { mountLivenessPage };
