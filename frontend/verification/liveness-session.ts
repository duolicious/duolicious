import type { AppThemeName } from '../app-theme/app-theme';

type LivenessSession = {
  session_id: string
  region: string
  credentials: {
    access_key_id: string
    secret_access_key: string
    session_token: string
    expiration: string
  }
};

type LivenessMessage =
  | { type: 'complete' }
  | { type: 'cancel' }
  | { type: 'error', state: string };

type LivenessViewProps = {
  session: LivenessSession
  themeName: AppThemeName
  onMessage: (message: LivenessMessage) => void
};

export {
  LivenessMessage,
  LivenessSession,
  LivenessViewProps,
};
