import { beforeEach, expect, jest, test } from '@jest/globals';
import { api } from './api';

jest.mock('../kv-storage/session-token', () => ({ sessionToken: async () => null }));
jest.mock('../network/network', () => ({ EV_NETWORK_CAME_ONLINE: 'network-came-online' }));

const respondWith = (...statuses: number[]) => {
  const fetch = jest.fn(async () => new Response('', { status: statuses.shift() }));
  globalThis.fetch = fetch;
  return fetch;
};

beforeEach(() => {
  jest.spyOn(Math, 'random').mockReturnValue(0);
  jest.spyOn(console, 'log').mockReturnValue(undefined);
});

test('a request recovers from a passing server error', async () => {
  respondWith(500, 200);

  expect((await api('post', '/answer')).ok).toBe(true);
});

test('a request which keeps failing returns the server’s error', async () => {
  const fetch = respondWith(500, 500, 500, 500);

  expect((await api('post', '/answer')).status).toBe(500);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('a request which mustn’t be repeated is sent once', async () => {
  const fetch = respondWith(500, 500);

  const response = await api('post', '/answer', {}, { maxRetries: 0 });

  expect(response.status).toBe(500);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('a failure the API reports itself is returned at once', async () => {
  const fetch = respondWith(502, 502);

  expect((await api('post', '/age-check')).status).toBe(502);
  expect(fetch).toHaveBeenCalledTimes(1);
});
