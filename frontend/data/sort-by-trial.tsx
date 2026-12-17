import { Platform } from 'react-native';
import { japi } from '../api/api';
import { hash, reportMemberExposure } from '../api/experiments';
import type { SignedInUser } from '../events/signed-in-user';

// Half of the people who sign up on the web start with their search sorted by
// "Recently online" rather than "Match percentage". They're assigned, and
// reported as exposed, the moment they finish signing up: the default decides
// what the first search they ever see looks like, so nobody who signs up goes
// unexposed. Signing up is also the only time anyone's assigned, which keeps
// earlier members out of the trial.
const SORT_BY_TRIAL = 'search-sort-default-recently-online';

const SORT_BY_TRIAL_VARIANTS = ['control', 'recently-online'] as const;

const SORT_BY_TRIAL_DEFAULT = 'Recently online';

type SortByTrialVariant = typeof SORT_BY_TRIAL_VARIANTS[number];

const sortByTrialVariant = (personId: number): SortByTrialVariant =>
  SORT_BY_TRIAL_VARIANTS[
    hash(`${personId}:${SORT_BY_TRIAL}`) % SORT_BY_TRIAL_VARIANTS.length];

const storageKey = (personId: number): string =>
  `sort_by_trial_default:${personId}`;

const startSortByTrial = async (newMember: unknown): Promise<void> => {
  if (Platform.OS !== 'web') return;

  const { person_id: personId, person_uuid: personUuid } =
    (newMember ?? {}) as { person_id?: unknown, person_uuid?: unknown };

  if (typeof personId !== 'number' || typeof personUuid !== 'string') return;

  const variant = sortByTrialVariant(personId);

  reportMemberExposure(personUuid, SORT_BY_TRIAL, variant);

  if (variant !== 'recently-online') return;

  try {
    localStorage.setItem(storageKey(personId), SORT_BY_TRIAL_DEFAULT);
  } catch {
    // Without storage, the sort still applies. It's just counted as a filter
    // the member changed.
  }

  await japi('post', '/search-filter', { sort_by: SORT_BY_TRIAL_DEFAULT });
};

// The server can't tell a sort the trial chose from one the member chose, so
// the browser they signed up in remembers which default they were given.
const sortByTrialDefaults = (
  signedInUser: SignedInUser | undefined,
): { sort_by?: string } => {
  if (Platform.OS !== 'web' || signedInUser === undefined) return {};

  try {
    const isTreated =
      localStorage.getItem(storageKey(signedInUser.personId)) !== null;

    return isTreated ? { sort_by: SORT_BY_TRIAL_DEFAULT } : {};
  } catch {
    return {};
  }
};

export {
  sortByTrialDefaults,
  sortByTrialVariant,
  startSortByTrial,
};
