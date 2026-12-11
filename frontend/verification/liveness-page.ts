import { AppRegistry } from 'react-native';
import { LivenessMessage, LivenessViewProps } from './liveness-session';
import { AgeCheckMessage, AgeCheckViewProps } from './age-check-session';

type LivenessPageProps = {
  duoLiveness?: Omit<LivenessViewProps, 'onMessage'>
  duoAgeCheck?: Omit<AgeCheckViewProps, 'onMessage'>
};

type LivenessPageReady = { type: 'ready' };

declare global {
  interface Window extends LivenessPageProps {
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

const isFramed = window.parent !== window;

const postMessage = (
  message: LivenessMessage | AgeCheckMessage | LivenessPageReady
) => isFramed
  ? window.parent.postMessage(message, location.origin)
  : window.ReactNativeWebView?.postMessage(JSON.stringify(message));

const receiveProps = () => new Promise<LivenessPageProps>((resolve) => {
  if (!isFramed) {
    resolve(window);
    return;
  }

  window.addEventListener('message', (event: MessageEvent<LivenessPageProps>) => {
    if (event.origin === location.origin && event.source === window.parent) {
      resolve(event.data);
    }
  });
  postMessage({ type: 'ready' });
});

const mountLivenessPage = async (root: HTMLElement) => {
  const { duoAgeCheck, duoLiveness } = await receiveProps();

  if (duoAgeCheck) {
    const { KidAgeCheck } = await import('./kid-age-check');
    root.style.display = 'flex';
    root.style.minHeight = '100vh';
    AppRegistry.registerComponent('age-check', () => KidAgeCheck);
    AppRegistry.runApplication('age-check', {
      rootTag: root,
      initialProps: { ...duoAgeCheck, onMessage: postMessage },
    });
    return;
  }

  if (duoLiveness) {
    const { startFaceCheck } = await import('./face-check');
    startFaceCheck(root, duoLiveness, postMessage);
  }
};

export { LivenessPageProps, LivenessPageReady, mountLivenessPage };
