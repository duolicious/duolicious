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

type PostMessage = (message: LivenessMessage | AgeCheckMessage) => void;

const connect = () => new Promise<[LivenessPageProps, PostMessage]>((resolve) => {
  if (window.parent === window) {
    resolve([
      window,
      (message) => window.ReactNativeWebView?.postMessage(JSON.stringify(message)),
    ]);
    return;
  }

  window.addEventListener('message', (event: MessageEvent<LivenessPageProps>) => {
    const port = event.ports[0];
    if (event.origin === location.origin && port) {
      resolve([event.data, (message) => port.postMessage(message)]);
    }
  });

  const ready: LivenessPageReady = { type: 'ready' };
  window.parent.postMessage(ready, location.origin);
});

const mountLivenessPage = async (root: HTMLElement) => {
  const [{ duoAgeCheck, duoLiveness }, postMessage] = await connect();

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
