import { japi } from '../api/api';
import { listen, notify } from '../events/events';
import { SomethingWentWrongToast } from '../components/toast';
import { LivenessMessage, LivenessSession } from './liveness-session';

const EVENT_KEY_SESSION = 'liveness-session';
const EVENT_KEY_RESULT = 'liveness-result';

type LivenessResult = LivenessMessage & { sessionId: string };

const requestLivenessSession = async (
): Promise<LivenessSession | 'rate-limited' | undefined> => {
  const response = await japi<LivenessSession>('post', '/liveness-session');

  if (response.status === 429) {
    return 'rate-limited';
  }

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return undefined;
  }

  return response.json;
};

const showLivenessCheck = (session: LivenessSession) => {
  notify<LivenessSession>(EVENT_KEY_SESSION, session);
};

const listenLivenessSession = (
  f: (session: LivenessSession | undefined) => void
) => {
  return listen<LivenessSession>(EVENT_KEY_SESSION, f);
};

const notifyLivenessResult = (result: LivenessResult) => {
  notify<LivenessResult>(EVENT_KEY_RESULT, result);
};

const listenLivenessResult = (
  f: (result: LivenessResult) => Promise<void>
) => {
  return listen<LivenessResult>(EVENT_KEY_RESULT, f);
};

export {
  listenLivenessResult,
  listenLivenessSession,
  notifyLivenessResult,
  requestLivenessSession,
  showLivenessCheck,
};
