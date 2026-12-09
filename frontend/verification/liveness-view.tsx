import { WebView } from 'react-native-webview';
import { LIVENESS_PAGE_URL } from '../env/env';
import { LivenessViewProps } from './liveness-session';

const LivenessView = ({ onMessage, ...props }: LivenessViewProps) => (
  <WebView
    source={{ uri: LIVENESS_PAGE_URL }}
    originWhitelist={[new URL(LIVENESS_PAGE_URL).origin]}
    injectedJavaScriptBeforeContentLoaded={
      `window.duoLiveness = ${JSON.stringify(props)}; true;`
    }
    mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
    allowsInlineMediaPlayback
    mediaPlaybackRequiresUserAction={false}
    style={{ backgroundColor: 'transparent' }}
    onMessage={(event) => onMessage(JSON.parse(event.nativeEvent.data))}
  />
);

export { LivenessView };
