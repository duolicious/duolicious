import LivenessDetector from './liveness-detector';
import { LivenessViewProps } from './liveness-session';

declare global {
  interface Window {
    duoLiveness?: Omit<LivenessViewProps, 'onMessage'>
    ReactNativeWebView?: { postMessage: (message: string) => void }
  }
}

const hostProps = () => {
  const props = window.frameElement?.getAttribute('data-liveness');
  return props ? JSON.parse(props) : undefined;
};

const postToHost = (message: string) => window.ReactNativeWebView
  ? window.ReactNativeWebView.postMessage(message)
  : window.parent.postMessage(message, window.location.origin);

const LivenessPage = () => {
  const props = window.duoLiveness ?? hostProps();

  if (!props) {
    return null;
  }

  return (
    <>
      <link rel="stylesheet" href="/amplify-ui.css" precedence="default" />
      <LivenessDetector
        {...props}
        onMessage={(message) => postToHost(JSON.stringify(message))}
      />
    </>
  );
};

export default LivenessPage;
