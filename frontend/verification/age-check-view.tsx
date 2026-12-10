import { WebView } from 'react-native-webview';
import { LIVENESS_PAGE_URL } from '../env/env';
import { AgeCheckViewProps } from './age-check-session';

const AgeCheckView = ({ onMessage, ...props }: AgeCheckViewProps) => (
  <WebView
    source={{ uri: LIVENESS_PAGE_URL }}
    originWhitelist={[new URL(LIVENESS_PAGE_URL).origin]}
    injectedJavaScriptBeforeContentLoaded={
      `window.duoAgeCheck = ${JSON.stringify(props)}; true;`
    }
    style={{ backgroundColor: 'transparent' }}
    onMessage={(event) => onMessage(JSON.parse(event.nativeEvent.data))}
  />
);

export { AgeCheckView };
