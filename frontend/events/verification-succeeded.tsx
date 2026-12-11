import { listen, notify } from './events';

const EV_VERIFICATION_SUCCEEDED = 'verification-succeeded';

const notifyVerificationSucceeded = () => notify(EV_VERIFICATION_SUCCEEDED);

const listenVerificationSucceeded = (f: () => void) =>
  listen(EV_VERIFICATION_SUCCEEDED, f);

export {
  listenVerificationSucceeded,
  notifyVerificationSucceeded,
};
