import { FaceLivenessDetectorCore } from '@aws-amplify/ui-react-liveness';
import '@aws-amplify/ui-react/styles.css';
import './liveness-detector.css';
import { LivenessViewProps } from './liveness-session';

const displayText = {
  hintConnectingText: 'Connecting…',
  hintVerifyingText: 'Verifying…',
  startScreenBeginCheckText: 'Start',
};

const LivenessDetector = ({ session, themeName, onMessage }: LivenessViewProps) => {
  const { credentials } = session;

  return (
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
  );
};

export default LivenessDetector;
