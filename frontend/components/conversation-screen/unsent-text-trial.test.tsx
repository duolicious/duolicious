import { afterEach, expect, jest, test } from '@jest/globals';
import { Platform } from 'react-native';
import { exposeToUnsentTextTrial } from './unsent-text-trial';
import { reportMemberExposure } from '../../api/experiments';
import { setSignedInUser } from '../../events/signed-in-user';

jest.mock('../../api/experiments', () => ({
  reportMemberExposure: jest.fn(async () => undefined),
  markWebVisitorAsMember: jest.fn(),
}));

const signIn = (personId: number) => setSignedInUser({
  personId,
  personUuid: `uuid-${personId}`,
  units: 'Metric',
  sessionToken: '',
  pendingClub: null,
  name: null,
  hasGold: false,
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.mocked(reportMemberExposure).mockClear();
  setSignedInUser(undefined);
});

test('members on the web are split in two and reported', () => {
  jest.replaceProperty(Platform, 'OS', 'web');

  signIn(10);
  expect(exposeToUnsentTextTrial()).toBe('control');

  signIn(11);
  expect(exposeToUnsentTextTrial()).toBe('copy-back');

  expect(jest.mocked(reportMemberExposure).mock.calls).toEqual([
    ['uuid-10', 'unsent-message-text', 'control'],
    ['uuid-11', 'unsent-message-text', 'copy-back'],
  ]);
});

test('native apps keep the control and report nothing', () => {
  jest.replaceProperty(Platform, 'OS', 'ios');

  signIn(11);
  expect(exposeToUnsentTextTrial()).toBe('control');

  expect(reportMemberExposure).not.toHaveBeenCalled();
});
