import { japi } from '../api/api';
import { listen, notify } from '../events/events';
import { delay } from '../util/util';
import { maybeShowSatisfactionSurvey } from '../components/modal/satisfaction-survey-modal';
import { maybeRequestReview } from '../store-review/store-review';
import { markSearchResultsStale } from '../events/stale-search-results';
import { notifyVerificationSucceeded } from '../events/verification-succeeded';

type VerificationStatus =
  | 'uploading-photo'
  | 'enqueued'
  | 'running'
  | 'success'
  | 'failure'
  | 'age-check';

type VerificationEvent = {
  photos?: {
    [position: string]: boolean | null
  }
  gender?: boolean
  age?: boolean
  ethnicity?: boolean
  status?: VerificationStatus | 'rate-limited'
  message?: string
};

type GetVerificationResponse = {
  status?: VerificationStatus
  message?: string
  verified_photos?: {
    [position: string]: boolean
  }
  verified_gender?: boolean
  verified_age?: boolean
  verified_ethnicity?: boolean
};

const EV_UPDATED_VERIFICATION = 'updated-verification';

const maxDailySelfies = 'eight';

const dailyLimitMessage =
  `You can try up to ${maxDailySelfies} times per day. Please try again tomorrow.`;

const notifyUpdatedVerification = (e: VerificationEvent) => {
  notify<VerificationEvent>(EV_UPDATED_VERIFICATION, e);
};

const listenUpdatedVerification = (f: (e: VerificationEvent) => void) => {
  return listen<VerificationEvent>(EV_UPDATED_VERIFICATION, f);
};

const verificationWatcher = async () => {
  let checkUntil = null as null | Date;
  let lastStatus = '';

  listen(
    'watch-verification',
    () => {
      checkUntil = new Date(Date.now() + 60 * 1000); // A minute from now
      lastStatus = '';
    },
  );

  while (true) {
    await delay(1000);

    if (checkUntil === null) {
      continue;
    }

    const isTimeReached = new Date() > checkUntil;
    const isDone = ['success', 'failure', 'age-check'].includes(lastStatus);

    if (isTimeReached && !isDone) {
      notifyUpdatedVerification({
        status: 'failure',
        message: 'Verification took too long. Try again later.',
      });

      lastStatus = 'failure';
    }

    if (isTimeReached) {
      continue;
    }

    if (isDone) {
      continue;
    }

    const response = await japi<GetVerificationResponse>('get', '/check-verification');

    if (!response.ok || !response.json) {
      console.error('Verification response not ok:', response);
      continue;
    }

    notifyUpdatedVerification({
      status: response.json.status,
      message: response.json.message,
      photos: response.json.verified_photos,
      gender: response.json.verified_gender,
      age: response.json.verified_age,
      ethnicity: response.json.verified_ethnicity,
    });

    if (response.json.status === 'success') {
      markSearchResultsStale();
      notifyVerificationSucceeded();
      maybeRequestReview(3000);
      maybeShowSatisfactionSurvey('verification', 3000);
    }

    lastStatus = response.json.status ?? '';
  }
};

export {
  VerificationEvent,
  VerificationStatus,
  dailyLimitMessage,
  listenUpdatedVerification,
  maxDailySelfies,
  notifyUpdatedVerification,
  verificationWatcher,
};
