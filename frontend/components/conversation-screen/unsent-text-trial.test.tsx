import { afterEach, expect, jest, test } from '@jest/globals';
import { Platform } from 'react-native';
import { exposeToUnsentTextTrial } from './unsent-text-trial';
import { reportMemberExposure } from '../../api/experiments';
import { setSignedInUser } from '../../events/signed-in-user';

jest.mock('../../api/experiments', () => ({
  get memberVariant() {
    return jest.requireActual<typeof import('../../api/experiments')>(
      '../../api/experiments').memberVariant;
  },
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

  signIn(4);
  expect(exposeToUnsentTextTrial()).toBe('control');

  signIn(5);
  expect(exposeToUnsentTextTrial()).toBe('control');

  signIn(6);
  expect(exposeToUnsentTextTrial()).toBe('copy-back');

  expect(jest.mocked(reportMemberExposure).mock.calls).toEqual([
    ['uuid-4', 'unsent-message-text', 'control'],
    ['uuid-5', 'unsent-message-text', 'control'],
    ['uuid-6', 'unsent-message-text', 'copy-back'],
  ]);
});

test('the split is independent of splits by id remainder', () => {
  jest.replaceProperty(Platform, 'OS', 'web');

  const copyBackShare = (divisor: number, remainder: number) => {
    const ids = Array.from({ length: 6000 }, (_, i) => 402441 + i)
      .filter((id) => id % divisor === remainder);

    const copiedBack = ids.filter((id) => {
      signIn(id);
      return exposeToUnsentTextTrial() === 'copy-back';
    });

    return copiedBack.length / ids.length;
  };

  for (const divisor of [2, 4, 6]) {
    for (let remainder = 0; remainder < divisor; remainder++) {
      expect(copyBackShare(divisor, remainder)).toBeGreaterThan(0.45);
      expect(copyBackShare(divisor, remainder)).toBeLessThan(0.55);
    }
  }
});

test('native apps keep the control and report nothing', () => {
  jest.replaceProperty(Platform, 'OS', 'ios');

  signIn(6);
  expect(exposeToUnsentTextTrial()).toBe('control');

  expect(reportMemberExposure).not.toHaveBeenCalled();
});
