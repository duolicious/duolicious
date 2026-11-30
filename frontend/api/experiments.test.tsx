import { jest } from '@jest/globals';

const load = (OS = 'web') => {
  jest.resetModules();

  const { Platform } = require('react-native');
  Object.defineProperty(Platform, 'OS', { value: OS, configurable: true });

  const japi = jest.fn(async () => ({}));
  jest.doMock('./api', () => ({ japi }));

  const experiments = require('./experiments');

  const variantOf = (
    experiment: string,
    variants: readonly [string, ...string[]],
    isExposure?: boolean,
  ): string =>
    experiments.experimentVariant(experiment, variants, isExposure);

  return { ...experiments, japi, variantOf };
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

test('a visitor keeps their ID and variants across page loads', () => {
  const first = load();
  const variant = first.variantOf('hero-copy', ['control', 'short']);
  const second = load();

  expect(first.webVisitorId).toMatch(/^[0-9a-f-]{36}$/);
  expect(second.webVisitorId).toBe(first.webVisitorId);
  expect(second.variantOf('hero-copy', ['control', 'short'])).toBe(variant);
});

test('visitors are split evenly and independently between experiments', () => {
  let short = 0;
  let sameGroup = 0;
  for (let i = 0; i < 200; i++) {
    localStorage.setItem('web_visitor_id', `visitor-${i}`);
    const { variantOf } = load();
    const heroCopy = variantOf('hero-copy', ['control', 'short']);
    const cta = variantOf('cta', ['control', 'short']);
    short += heroCopy === 'short' ? 1 : 0;
    sameGroup += heroCopy === cta ? 1 : 0;
  }
  expect(short).toBeGreaterThan(80);
  expect(short).toBeLessThan(120);
  expect(sameGroup).toBeGreaterThan(80);
  expect(sameGroup).toBeLessThan(120);
});

test('an exposure is reported once per page load', () => {
  const { variantOf, japi, webVisitorId } = load();
  const variant = variantOf('hero-copy', ['control', 'short']);
  variantOf('hero-copy', ['control', 'short']);

  expect(japi.mock.calls).toEqual([['post', '/experiment-exposure', {
    web_visitor_id: webVisitorId,
    experiment: 'hero-copy',
    variant,
  }]]);
});

test('a variant can be read without reporting an exposure', () => {
  const { variantOf, japi } = load();
  const variant = variantOf('hero-copy', ['control', 'short'], false);

  expect(japi).not.toHaveBeenCalled();
  expect(variantOf('hero-copy', ['control', 'short'])).toBe(variant);
  expect(japi).toHaveBeenCalledTimes(1);
});

test('native apps always get the control and report nothing', () => {
  const { variantOf, japi, webVisitorId } = load('ios');

  expect(webVisitorId).toBeUndefined();
  expect(variantOf('hero-copy', ['control', 'short'])).toBe('control');
  expect(japi).not.toHaveBeenCalled();
});

test('a browser that has signed in gets the control and reports nothing', () => {
  for (let i = 0; i < 20; i++) {
    localStorage.setItem('web_visitor_id', `visitor-${i}`);
    const { variantOf, japi, markWebVisitorAsMember } = load();
    markWebVisitorAsMember();

    expect(variantOf('hero-copy', ['control', 'short'])).toBe('control');
    expect(japi).not.toHaveBeenCalled();
  }
});

test('a member exposure is reported once, under a hash of their UUID', async () => {
  const { reportMemberExposure, japi } = load();
  const personUuid = '3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b';

  await reportMemberExposure(personUuid, 'inbox-sort', 'control');
  await reportMemberExposure(personUuid, 'inbox-sort', 'control');

  expect(japi.mock.calls).toEqual([['post', '/experiment-exposure', {
    // What Postgres gives for the same person:
    // substring(encode(sha256(uuid::text::bytea), 'hex') for 32)::uuid
    web_visitor_id: '6227e0da-4c94-1b9e-5a9f-a07e0bfdb4c9',
    experiment: 'inbox-sort',
    variant: 'control',
  }]]);
});

test('a member is reported once for each experiment', async () => {
  const { reportMemberExposure, japi } = load();
  const personUuid = '3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b';

  await reportMemberExposure(personUuid, 'inbox-sort', 'control');
  await reportMemberExposure(personUuid, 'paywall', 'control');

  expect(japi).toHaveBeenCalledTimes(2);
});

test('native apps report no member exposures', async () => {
  const { reportMemberExposure, japi } = load('ios');

  await reportMemberExposure(
    '3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b', 'inbox-sort', 'control');

  expect(japi).not.toHaveBeenCalled();
});
