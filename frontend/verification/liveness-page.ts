import { startFaceCheck } from './face-check';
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
    const { mountAgeCheck } = await import('./age-check-page');
    mountAgeCheck(root, { ...ageCheck, onMessage: postMessage });
    return;
  }

  if (liveness) {
    startFaceCheck(root, liveness, postMessage);
  }
};

export { mountLivenessPage };
