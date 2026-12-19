import { japi } from '../api/api';
import { listen, notify } from '../events/events';
import { SomethingWentWrongToast } from '../components/toast';
import { AgeCheckSession } from './age-check-session';
import { dailyLimitMessage } from './verification';

const EVENT_KEY_SESSION = 'age-check-session';
const EVENT_KEY_CLOSED = 'age-check-closed';

type AgeCheckResult = {
  status: 'queued' | 'failure' | 'age-check' | 'rate-limited'
  message: string
};

const rateLimitedResult: AgeCheckResult = {
  status: 'rate-limited',
  message: dailyLimitMessage,
};

const startAgeCheck = async (): Promise<AgeCheckResult | undefined> => {
  const response = await japi<AgeCheckSession | AgeCheckResult>(
    'post',
    '/age-check',
  );

  if (response.status === 429) {
    return rateLimitedResult;
  }

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return undefined;
  }

  if ('country_code' in response.json) {
    notify<AgeCheckSession>(EVENT_KEY_SESSION, response.json);
    return undefined;
  }

  return response.json;
};

const claimAgeCheck = async (claimToken: string) => {
  const response = await japi(
    'post',
    '/age-check/claim',
    { claim_token: claimToken },
  );

  if (!response.ok) {
    notify('toast', SomethingWentWrongToast);
  }
};

const finishAgeCheck = async (): Promise<AgeCheckResult | undefined> => {
  const response = await japi<AgeCheckResult>(
    'post',
    '/age-check/finish',
    undefined,
    { maxRetries: 0 },
  );

  if (response.status === 429) {
    return rateLimitedResult;
  }

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return undefined;
  }

  return response.json;
};

const listenAgeCheckSession = (
  f: (session: AgeCheckSession | undefined) => void
) => {
  return listen<AgeCheckSession>(EVENT_KEY_SESSION, f);
};

const notifyAgeCheckClosed = () => {
  notify(EVENT_KEY_CLOSED);
};

const listenAgeCheckClosed = (f: () => Promise<void>) => {
  return listen(EVENT_KEY_CLOSED, f);
};

export {
  AgeCheckResult,
  claimAgeCheck,
  finishAgeCheck,
  listenAgeCheckClosed,
  listenAgeCheckSession,
  notifyAgeCheckClosed,
  startAgeCheck,
};
