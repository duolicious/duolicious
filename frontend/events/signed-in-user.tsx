import { useLayoutEffect, useState } from 'react';
import { Platform } from 'react-native';
import { listen, notify, lastEvent, useDerivedEvent } from './events';
import type { ClubItem } from '../club/club';
import { markWebVisitorAsMember } from '../api/experiments';

// Public type used across the app
type SignedInUser = {
  personId: number
  personUuid: string,
  units: 'Metric' | 'Imperial'
  sessionToken: string
  pendingClub: ClubItem | null
  name: string | null
  hasGold: boolean
};

const EVENT_KEY = 'signed-in-user';

// Synchronous getter for non-React contexts
const getSignedInUser = (): SignedInUser | undefined => {
  return lastEvent<SignedInUser | undefined>(EVENT_KEY);
};

// Setter that updates global state via the event bus
const setSignedInUser = (
  next: SignedInUser | undefined | ((prev: SignedInUser | undefined) => SignedInUser | undefined)
) => {
  const prev = getSignedInUser();
  const value = typeof next === 'function' ? (next as (p: SignedInUser | undefined) => SignedInUser | undefined)(prev) : next;
  if (value) {
    markWebVisitorAsMember();
  }
  notify<SignedInUser | undefined>(EVENT_KEY, value);
};

// React hook for components to subscribe to changes
const useSignedInUser = () => {
  const [value, setValue] = useState<SignedInUser | undefined>(getSignedInUser());

  useLayoutEffect(() => {
    return listen<SignedInUser | undefined>(EVENT_KEY, (v) => setValue(v), true);
  }, []);

  return [value, setSignedInUser] as const;
};

const listenSignedInUser = (
  listener: (signedInUser: SignedInUser | undefined) => void,
) => listen<SignedInUser | undefined>(EVENT_KEY, listener);

const useDerivedSignedInUser = <U,>(
  derive: (signedInUser: SignedInUser | undefined) => U,
): U => useDerivedEvent<SignedInUser | undefined, U>(EVENT_KEY, derive, []);

const useHasGold = (): boolean =>
  useDerivedSignedInUser((signedInUser) => signedInUser?.hasGold ?? false);

const isWebLoggedOut = (): boolean =>
  Platform.OS === 'web' && !getSignedInUser();

const useIsWebLoggedOut = (): boolean => {
  const [signedInUser] = useSignedInUser();
  return Platform.OS === 'web' && !signedInUser;
};

export {
  SignedInUser,
  getSignedInUser,
  setSignedInUser,
  listenSignedInUser,
  useSignedInUser,
  useDerivedSignedInUser,
  useHasGold,
  isWebLoggedOut,
  useIsWebLoggedOut,
};
