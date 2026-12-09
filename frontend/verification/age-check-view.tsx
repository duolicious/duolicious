import { WebView } from 'react-native-webview';

const DONE = 'age-check-done';

const FORWARD_RESULT = `
  window.addEventListener('message', (event) => {
    if (event.data && event.data.eventType === 'Verification.Result') {
      window.ReactNativeWebView.postMessage('${DONE}');
    }
  });
  true;
`;

const AgeCheckView = ({ url, onDone }: { url: string, onDone: () => void }) => (
  <WebView
    source={{ uri: url }}
    injectedJavaScriptBeforeContentLoaded={FORWARD_RESULT}
    mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
    allowsInlineMediaPlayback
    mediaPlaybackRequiresUserAction={false}
    style={{ backgroundColor: 'transparent' }}
    onMessage={(event) => event.nativeEvent.data === DONE && onDone()}
  />
);

export { AgeCheckView };
