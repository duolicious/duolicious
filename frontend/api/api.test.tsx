import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { notify } from '../events/events';
import { api } from './api';

jest.mock('../kv-storage/session-token', () => ({ sessionToken: async () => null }));
jest.mock('../network/network', () => ({ EV_NETWORK_CAME_ONLINE: 'network-came-online' }));

const noConnection = 0;

const respondWith = (...statuses: number[]) => {
  const fetch = jest.fn(async () => {
    const status = statuses.shift();
    if (status === noConnection) {
      throw new Error();
    }
    return new Response('', { status });
  });
  globalThis.fetch = fetch;
  return fetch;
};

beforeEach(() => {
  jest.spyOn(Math, 'random').mockReturnValue(0);
  jest.spyOn(console, 'log').mockReturnValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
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

test('a request without a retry limit outlasts a long outage', async () => {
  const fetch = respondWith(...Array(10).fill(503), 200);

  const response = await api('post', '/check-session-token', {}, { retryOnTransientError: true });

  expect(response.ok).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(11);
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

test('a request the server keeps refusing returns the error right after its last try', async () => {
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(1);
  const fetch = respondWith(503, 503, 503);
  const onAnswer = jest.fn();

  api('get', '/feed-v2', {}, { maxRetries: 2, retryOnTransientError: true }).then(onAnswer);
  await jest.advanceTimersByTimeAsync(8000);

  expect(fetch).toHaveBeenCalledTimes(3);
  expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }));
});

describe('when the network comes back', () => {
  const comeOnline = async () => {
    notify('network-came-online', true);
    await jest.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(1);
  });

  test.each([
    {},
    { maxRetries: 2, retryOnTransientError: true },
  ])('a request which couldn’t connect starts over each time with %j', async (config) => {
    const fetch = respondWith(...Array(6).fill(noConnection), 200);

    const response = api('get', '/feed-v2', {}, config);
    await jest.advanceTimersByTimeAsync(0);
    await comeOnline();
    expect(fetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(8000);
    expect(fetch).toHaveBeenCalledTimes(4);

    await comeOnline();
    expect(fetch).toHaveBeenCalledTimes(5);

    await jest.advanceTimersByTimeAsync(8000);
    expect((await response).ok).toBe(true);
  });

  test('a request which still can’t connect gives up', async () => {
    const fetch = respondWith(...Array(4).fill(noConnection));

    const response = api('get', '/feed-v2', {}, { maxRetries: 2 });
    await jest.advanceTimersByTimeAsync(0);
    await comeOnline();
    await jest.advanceTimersByTimeAsync(22000);

    expect((await response).ok).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  test('a request which mustn’t be repeated still isn’t', async () => {
    const fetch = respondWith(noConnection, 200);

    const response = api('post', '/answer', {}, { maxRetries: 0 });
    await jest.advanceTimersByTimeAsync(0);
    await comeOnline();

    expect((await response).ok).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    [500, {}],
    [503, { retryOnTransientError: true }],
  ])('a request the server refused with %s keeps waiting', async (status, config) => {
    const fetch = respondWith(status, status, noConnection, 200);

    const response = api('get', '/feed-v2', {}, config);
    await jest.advanceTimersByTimeAsync(2000);
    await comeOnline();
    await jest.advanceTimersByTimeAsync(5000);
    expect(fetch).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(1000);
    await comeOnline();
    expect((await response).ok).toBe(true);
  });
});
