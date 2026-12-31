import {
  API_URL,
} from '../env/env';
import * as _ from "lodash";
import { sessionToken } from '../kv-storage/session-token';
import { delay, makeBackoff } from '../util/util';
import { nextEvent } from '../events/events';
import { EV_NETWORK_CAME_ONLINE } from '../network/network';
import { SOMETHING_WENT_WRONG, notifyErrorToast } from '../components/toast';

const CLIENT_VERSION = 11;

const DEFAULT_SERVER_ERROR_RETRIES = 2;

type ApiResponse<T = unknown> = {
  ok: boolean
  clientError: boolean
  json: T | undefined,
  text: string | undefined,
  status: number
  validationErrors: string[] | null
};

type Config = {
  timeout?: number,
  maxRetries?: number,
  showValidationToast?: boolean,
  retryOnTransientError?: boolean,
};

const parseErrors = (errors: unknown): string[] => {
  if (!Array.isArray(errors)) {
    return [SOMETHING_WENT_WRONG];
  }
  try {
    return errors.map(
      (e: { msg?: string }) => (e?.msg ?? SOMETHING_WENT_WRONG).split(",").slice(1).join(",").trim()
    );
  } catch {
    return [SOMETHING_WENT_WRONG];
  }
};

const api = async <T = unknown>(
  method: string,
  endpoint: string,
  init?: RequestInit,
  config: Config = {},
): Promise<ApiResponse<T>> => {
  const {
    timeout,
    maxRetries,
    showValidationToast,
    retryOnTransientError,
  } = config;

  let response: Response | undefined;
  let json: T | undefined;
  let text: string | undefined;
  let numRetries = 0;
  const retryBackoff = makeBackoff();

  while (maxRetries === undefined || numRetries <= maxRetries) {
    [response, json] = [undefined, undefined];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout ?? 30000);

    const existingSessionToken = await sessionToken();

    const startsWithHttp = (
      endpoint.startsWith('http://') || endpoint.startsWith('https://'));
    const url = startsWithHttp ?
      endpoint :
      `${API_URL}${endpoint}`;

    const init_ = _.merge(
      {
        method: method.toUpperCase(),
        cache: 'no-store',
      },
      (
        existingSessionToken ? {
          headers: {
            'Authorization': `Bearer ${existingSessionToken}`
          }
        } :
          {}
      ),
      { signal: controller.signal },
      init,
    );

    try {
      response = await fetch(url, init_);
      if (
        (response.status === 500 &&
          numRetries < (maxRetries ?? DEFAULT_SERVER_ERROR_RETRIES)) ||
        (retryOnTransientError &&
          numRetries < (maxRetries ?? Infinity) &&
          (response.status === 429 ||
            (response.status >= 500 &&
             response.status <  600)))
      ) {
        throw new Error();
      } else {
        break;
      }
    } catch (error) {
      numRetries++;
      const jitteredDelayMs = retryBackoff.next();

      // TODO: There should be a message in the UI saying "you're offline" or something
      console.log(`Waiting ${(jitteredDelayMs / 1000).toFixed(1)} seconds and trying again; Caught error while fetching ${url}`, error);

      if (response) {
        await delay(jitteredDelayMs);
        continue;
      }

      const cameOnline = await nextEvent<boolean>(EV_NETWORK_CAME_ONLINE, jitteredDelayMs);

      if (cameOnline && maxRetries !== 0) {
        numRetries = 0;
        retryBackoff.reset();
      }
    } finally {
      // cancel the timeout whether there was an error or not
      clearTimeout(timeoutId);
    }
  }

  try { text = await response?.text(); } catch {}
  try { json = JSON.parse(text ?? ''); } catch {}

  const clientError = response && response.status >= 400 && response.status < 500;

  const validationErrors = clientError ? parseErrors(json) : null;

  if (validationErrors && showValidationToast) {
    for (const error of validationErrors) {
      notifyErrorToast(error);
    }
  }

  return {
    ok: response?.ok ?? false,
    clientError: clientError ?? false,
    json,
    text,
    status: response?.status ?? 0,
    validationErrors: validationErrors,
  }
};


const japi = async <T = unknown>(
  method: string,
  endpoint: string,
  body?: unknown,
  config?: Config,
): Promise<ApiResponse<T>> => {
  const init = body === undefined ? {} : {
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body)
  }

  return await api<T>(
    method,
    endpoint,
    init,
    config,
  );
};

const uriToBase64 = async (uri: string): Promise<string> => {
  const response = await fetch(uri);
  const blob = await response.blob();

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        // Safely access the base64 content
        const base64String = reader.result.split(',')[1];
        resolve(base64String);
      } else {
        // Handle the case where reader.result is not a string
        reject(new Error("Failed to read file as base64, result is not a string."));
      }
    };

    reader.onerror = () => {
      reject(new Error("Error reading file as base64."));
    };

    reader.readAsDataURL(blob);
  });
}

export {
  CLIENT_VERSION,
  ApiResponse,
  api,
  japi,
  uriToBase64,
};
