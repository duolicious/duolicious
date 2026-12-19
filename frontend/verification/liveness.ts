import { japi } from '../api/api';
import { listen, notify } from '../events/events';
import { SomethingWentWrongToast } from '../components/toast';
import { LivenessMessage, LivenessSession } from './liveness-session';
import { dailyLimitMessage, notifyUpdatedVerification } from './verification';

const EVENT_KEY_SESSION = 'liveness-session';
const EVENT_KEY_RESULT = 'liveness-result';

type LivenessResult = LivenessMessage & { sessionId: string };

const startLivenessCheck = async (): Promise<boolean> => {
  const response = await japi<LivenessSession>('post', '/liveness-session');

  if (response.status === 429) {
    notifyUpdatedVerification({
      status: 'rate-limited',
      message: dailyLimitMessage,
    });
    return true;
  }

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return false;
  }

  notify<LivenessSession>(EVENT_KEY_SESSION, response.json);
  return true;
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
  startLivenessCheck,
};
