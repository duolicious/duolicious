import { jest } from '@jest/globals';
import type { SignedInUser } from '../events/signed-in-user';

const load = (OS = 'web') => {
  jest.resetModules();

  const { Platform } = require('react-native');
  Object.defineProperty(Platform, 'OS', { value: OS, configurable: true });

  const japi = jest.fn(async () => ({ ok: true }));
  const reportMemberExposure = jest.fn();
  jest.doMock('../api/api', () => ({ japi }));
  jest.doMock('../api/experiments', () => ({
    ...jest.requireActual<typeof import('../api/experiments')>('../api/experiments'),
    reportMemberExposure,
  }));

  return { ...require('./sort-by-trial'), japi, reportMemberExposure };
};

const store = new Map<string, string>();

Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    clear: () => store.clear(),
  },
  configurable: true,
});

beforeEach(() => localStorage.clear());

const newMember = (personId: number) => ({
  person_id: personId,
  person_uuid: `uuid-${personId}`,
});

const member = (personId: number): SignedInUser => ({
  personId,
  personUuid: `uuid-${personId}`,
  units: 'Metric',
  sessionToken: 'token',
  pendingClub: null,
  name: null,
  hasGold: false,
});

const personIdIn = (
  variant: string,
  sortByTrialVariant: (personId: number) => string,
): number => {
  for (let personId = 1; ; personId++) {
    if (sortByTrialVariant(personId) === variant) return personId;
  }
};

test('people who sign up on the web are split evenly between the defaults', async () => {
  const { startSortByTrial, sortByTrialDefaults, japi } = load();

  let treated = 0;
  for (let personId = 1; personId <= 400; personId++) {
    await startSortByTrial(newMember(personId));
    treated += sortByTrialDefaults(member(personId)).sort_by ? 1 : 0;
  }

  expect(treated).toBeGreaterThan(170);
  expect(treated).toBeLessThan(230);
  expect(japi.mock.calls.length).toBe(treated);
});

test('the treated group starts out sorted by recently online', async () => {
  const { startSortByTrial, sortByTrialDefaults, sortByTrialVariant, japi } = load();
  const personId = personIdIn('recently-online', sortByTrialVariant);

  await startSortByTrial(newMember(personId));

  expect(japi.mock.calls).toEqual([
    ['post', '/search-filter', { sort_by: 'Recently online' }],
  ]);
  expect(sortByTrialDefaults(member(personId))).toEqual({
    sort_by: 'Recently online',
  });
});

test('the control group keeps the usual default', async () => {
  const { startSortByTrial, sortByTrialDefaults, sortByTrialVariant, japi } = load();
  const personId = personIdIn('control', sortByTrialVariant);

  await startSortByTrial(newMember(personId));

  expect(japi).not.toHaveBeenCalled();
  expect(sortByTrialDefaults(member(personId))).toEqual({});
});

test('everyone who signs up on the web is reported, under their own variant', async () => {
  const { startSortByTrial, sortByTrialVariant, reportMemberExposure } = load();

  await startSortByTrial(newMember(1));
  await startSortByTrial(newMember(2));

  expect(reportMemberExposure.mock.calls).toEqual([
    ['uuid-1', 'search-sort-default-recently-online', sortByTrialVariant(1)],
    ['uuid-2', 'search-sort-default-recently-online', sortByTrialVariant(2)],
  ]);
});

test('native sign-ups, failed sign-ups and earlier members are left out', async () => {
  const native = load('ios');
  const treatedId = personIdIn('recently-online', native.sortByTrialVariant);

  await native.startSortByTrial(newMember(treatedId));

  expect(native.japi).not.toHaveBeenCalled();
  expect(native.reportMemberExposure).not.toHaveBeenCalled();

  const web = load();

  await web.startSortByTrial(undefined);

  expect(web.japi).not.toHaveBeenCalled();
  expect(web.reportMemberExposure).not.toHaveBeenCalled();
  expect(web.sortByTrialDefaults(member(treatedId))).toEqual({});
  expect(web.sortByTrialDefaults(undefined)).toEqual({});
});
