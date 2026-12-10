import { startFaceCheck } from './face-check';
import { LivenessViewProps } from './liveness-session';

declare global {
  interface Window {
    duoLiveness?: Omit<LivenessViewProps, 'onMessage'>
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

const mountLivenessPage = (root: HTMLElement) => {
  const props = window.duoLiveness;

  if (!props) {
    return;
  }

  startFaceCheck(root, props, (message) =>
    window.ReactNativeWebView?.postMessage(JSON.stringify(message)));
};

export { mountLivenessPage };
