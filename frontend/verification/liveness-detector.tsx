import { ThemeProvider } from '@aws-amplify/ui-react';
import { FaceLivenessDetectorCore } from '@aws-amplify/ui-react-liveness';
import '@aws-amplify/ui-react/styles/flex.css';
import '@aws-amplify/ui-react/styles/text.css';
import '@aws-amplify/ui-react/styles/button.css';
import '@aws-amplify/ui-react/styles/icon.css';
import '@aws-amplify/ui-react/styles/loader.css';
import '@aws-amplify/ui-react/styles/alert.css';
import '@aws-amplify/ui-react/styles/field.css';
import '@aws-amplify/ui-react/styles/liveness.css';
import '@aws-amplify/ui-react/styles/select.css';
import '@aws-amplify/ui-react/styles/selectField.css';
import '@aws-amplify/ui-react/styles/visuallyHidden.css';
import './liveness-detector.css';
import { LivenessViewProps } from './liveness-session';

const theme = { name: 'duo-liveness' };

const displayText = {
  hintConnectingText: 'Connecting…',
  hintVerifyingText: 'Verifying…',
  startScreenBeginCheckText: 'Start',
};

const LivenessDetector = ({ session, themeName, onMessage }: LivenessViewProps) => {
  const { credentials } = session;

  return (
    <ThemeProvider theme={theme}>
      <div className="duo-liveness" data-theme={themeName}>
        <FaceLivenessDetectorCore
          sessionId={session.session_id}
          region={session.region}
          onAnalysisComplete={async () => onMessage({ type: 'complete' })}
          onUserCancel={() => onMessage({ type: 'cancel' })}
          onError={({ state }) => onMessage({ type: 'error', state })}
          components={{ CancelButton: null }}
          displayText={displayText}
          config={{
            credentialProvider: async () => ({
              accessKeyId: credentials.access_key_id,
              secretAccessKey: credentials.secret_access_key,
              sessionToken: credentials.session_token,
              expiration: new Date(credentials.expiration),
            }),
          }}
        />
      </div>
    </ThemeProvider>
  );
};

export default LivenessDetector;
