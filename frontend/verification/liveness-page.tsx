import LivenessDetector from './liveness-detector';
import { LivenessViewProps } from './liveness-session';

declare global {
  interface Window {
    duoLiveness?: Omit<LivenessViewProps, 'onMessage'>
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

const LivenessPage = () => {
  const props = window.duoLiveness;

  if (!props) {
    return null;
  }

  return (
    <LivenessDetector
      {...props}
      onMessage={(message) =>
        window.ReactNativeWebView?.postMessage(JSON.stringify(message))}
    />
  );
};

export default LivenessPage;
