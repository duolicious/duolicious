import { Platform } from 'react-native';
import { hash, reportMemberExposure } from '../api/experiments';
import type { SignedInUser } from '../events/signed-in-user';

const SORT_BY_TRIAL = 'search-sort-without-longer-conversations';

const LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL = 413275;

const SORT_BY_TRIAL_VARIANTS = ['control', 'removed'] as const;

type SortByTrialVariant = typeof SORT_BY_TRIAL_VARIANTS[number];

const sortByTrialVariant = (
  signedInUser: SignedInUser | undefined,
): SortByTrialVariant | null => {
  const personId = signedInUser?.personId ?? 0;

  const isInTrial =
    Platform.OS === 'web' &&
    personId > LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL;

  return isInTrial
    ? SORT_BY_TRIAL_VARIANTS[
        hash(`${personId}:${SORT_BY_TRIAL}`) % SORT_BY_TRIAL_VARIANTS.length]
    : null;
};

const sortByTrialValues = (
  values: string[],
  signedInUser: SignedInUser | undefined,
): string[] =>
  sortByTrialVariant(signedInUser) === 'removed'
    ? values.filter((value) => value !== 'Longer conversations')
    : values;

const reportSortByTrialExposure = (
  signedInUser: SignedInUser | undefined,
): void => {
  const variant = sortByTrialVariant(signedInUser);

  if (signedInUser === undefined || variant === null) return;

  reportMemberExposure(signedInUser.personUuid, SORT_BY_TRIAL, variant);
};

export {
  LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL,
  reportSortByTrialExposure,
  sortByTrialValues,
  sortByTrialVariant,
};
