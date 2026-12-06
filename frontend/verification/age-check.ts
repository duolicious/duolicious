import { japi } from '../api/api';
import { listen, notify } from '../events/events';
import { SomethingWentWrongToast } from '../components/toast';

const EVENT_KEY_URL = 'age-check-url';
const EVENT_KEY_CLOSED = 'age-check-closed';

type AgeCheckMethod = 'id' | 'credit-card';

const startAgeCheck = async (method: AgeCheckMethod): Promise<boolean> => {
  const response = await japi<{ url: string }>(
    'post',
    '/age-check',
    { method },
  );

  if (!response.ok || !response.json) {
    notify('toast', SomethingWentWrongToast);
    return false;
  }

  notify<string>(EVENT_KEY_URL, response.json.url);
  return true;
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
  listenAgeCheckClosed,
  listenAgeCheckUrl,
  notifyAgeCheckClosed,
  startAgeCheck,
};
