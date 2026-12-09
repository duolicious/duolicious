import { japi } from '../api/api';
import { listen, notify } from '../events/events';
import { SomethingWentWrongToast } from '../components/toast';

const EVENT_KEY_URL = 'age-check-url';
const EVENT_KEY_CLOSED = 'age-check-closed';

type AgeCheckMethod = 'id' | 'credit-card';

type AgeCheckResult = {
  status: 'queued' | 'failure' | 'age-check'
  message: string
};

const startAgeCheck = async (
  method: AgeCheckMethod
): Promise<AgeCheckResult | undefined> => {
  const response = await japi<{ url: string } | AgeCheckResult>(
    'post',
    '/age-check',
    { method },
  );

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return undefined;
  }

  if ('url' in response.json) {
    notify<string>(EVENT_KEY_URL, response.json.url);
    return undefined;
  }

  return response.json;
};

const finishAgeCheck = async (): Promise<AgeCheckResult | undefined> => {
  const response = await japi<AgeCheckResult>(
    'post',
    '/age-check/finish',
    undefined,
    { maxRetries: 0 },
  );

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return undefined;
  }

  return response.json;
};

const listenAgeCheckUrl = (f: (url: string | undefined) => void) => {
  return listen<string>(EVENT_KEY_URL, f);
};

const notifyAgeCheckClosed = () => {
  notify(EVENT_KEY_CLOSED);
};

const listenAgeCheckClosed = (f: () => Promise<void>) => {
  return listen(EVENT_KEY_CLOSED, f);
};

export {
  AgeCheckMethod,
  AgeCheckResult,
  finishAgeCheck,
  listenAgeCheckClosed,
  listenAgeCheckUrl,
  notifyAgeCheckClosed,
  startAgeCheck,
};
