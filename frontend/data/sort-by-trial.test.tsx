import { jest } from '@jest/globals';
import type { SignedInUser } from '../events/signed-in-user';

const load = (OS = 'web') => {
  jest.resetModules();

  const { Platform } = require('react-native');
  Object.defineProperty(Platform, 'OS', { value: OS, configurable: true });

  const reportMemberExposure = jest.fn();
  jest.doMock('../api/api', () => ({ japi: jest.fn() }));
  jest.doMock('../api/experiments', () => ({
    ...jest.requireActual<typeof import('../api/experiments')>('../api/experiments'),
    reportMemberExposure,
  }));

  return { ...require('./sort-by-trial'), reportMemberExposure };
};

const member = (personId: number): SignedInUser => ({
  personId,
  personUuid: `uuid-${personId}`,
  units: 'Metric',
  sessionToken: 'token',
  pendingClub: null,
  name: null,
  hasGold: false,
});

const values = ['Match percentage', 'Similar clubs', 'Longer conversations', 'Distance'];

test('new web members are split evenly between keeping and losing the option', () => {
  const { sortByTrialValues, LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL } = load();

  let removed = 0;
  for (let i = 1; i <= 400; i++) {
    const shown = sortByTrialValues(values, member(LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL + i));
    removed += shown.includes('Longer conversations') ? 0 : 1;
    expect(shown.length).toBe(shown.includes('Longer conversations') ? 4 : 3);
  }

  expect(removed).toBeGreaterThan(170);
  expect(removed).toBeLessThan(230);
});

test('earlier members, signed-out visitors and native apps keep the option', () => {
  const web = load();
  const earlier = member(web.LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL);

  expect(web.sortByTrialVariant(earlier)).toBeNull();
  expect(web.sortByTrialValues(values, earlier)).toEqual(values);
  expect(web.sortByTrialValues(values, undefined)).toEqual(values);

  const native = load('ios');
  for (let i = 1; i <= 20; i++) {
    const later = member(native.LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL + i);
    expect(native.sortByTrialValues(values, later)).toEqual(values);
  }
});

test('only members in the trial are reported, under their own variant', () => {
  const { reportSortByTrialExposure, sortByTrialVariant, reportMemberExposure, LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL } = load();
  const later = member(LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL + 1);

  reportSortByTrialExposure(undefined);
  reportSortByTrialExposure(member(LAST_PERSON_ID_BEFORE_SORT_BY_TRIAL));
  reportSortByTrialExposure(later);

  expect(reportMemberExposure.mock.calls).toEqual([[
    later.personUuid,
    'search-sort-without-longer-conversations',
    sortByTrialVariant(later),
  ]]);
});
