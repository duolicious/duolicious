import { Platform } from 'react-native';
import { japi } from './api';

const webVisitorId = ((): string | undefined => {
  if (Platform.OS !== 'web') return undefined;

  try {
    const id = localStorage.getItem('web_visitor_id') ?? crypto.randomUUID();
    localStorage.setItem('web_visitor_id', id);
    return id;
  } catch {
    return undefined;
  }
})();

const markWebVisitorAsMember = (): void => {
  try {
    localStorage.setItem('web_visitor_is_member', 'true');
  } catch {
    return;
  }
};

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

const reported = new Set<string>();

const experimentVariant = <const V extends readonly [string, ...string[]]>(
  experiment: string,
  variants: V,
): V[number] => {
  if (webVisitorId === undefined) return variants[0];
  if (localStorage.getItem('web_visitor_is_member')) return variants[0];

  const variant = variants[hash(`${webVisitorId}:${experiment}`) % variants.length];

  if (!reported.has(experiment)) {
    reported.add(experiment);
    japi('post', '/experiment-exposure', {
      web_visitor_id: webVisitorId,
      experiment,
      variant,
    });
  }

  return variant;
};

// Members' exposures are stored alongside visitors', under a one-way hash of
// the member's UUID in place of a visitor ID. An exposure can be matched to an
// account while the account exists, by hashing each account's UUID, but it
// doesn't say whose it was once the account is deleted.
const memberExposureId = async (personUuid: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(personUuid));

  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
};

const memberVariant = <const V extends readonly [string, ...string[]]>(
  personId: number,
  experiment: string,
  variants: V,
): V[number] => variants[hash(`${personId}:${experiment}`) % variants.length];

const reportedMemberExposures = new Set<string>();

// For experiments which assign members to variants themselves, rather than
// assigning visitors with `experimentVariant`
const reportMemberExposure = async (
  personUuid: string,
  experiment: string,
  variant: string,
): Promise<void> => {
  if (Platform.OS !== 'web') return;

  const key = `${personUuid}:${experiment}`;

  if (reportedMemberExposures.has(key)) return;
  reportedMemberExposures.add(key);

  try {
    await japi('post', '/experiment-exposure', {
      web_visitor_id: await memberExposureId(personUuid),
      experiment,
      variant,
    });
  } catch {
    // Hashing is unavailable outside secure contexts
    return;
  }
};

export {
  webVisitorId,
  markWebVisitorAsMember,
  experimentVariant,
  memberVariant,
  reportMemberExposure,
};
