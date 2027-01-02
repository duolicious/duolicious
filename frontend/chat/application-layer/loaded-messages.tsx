import * as _ from 'lodash';
import { StoredMessage } from './index';

type Row = Pick<StoredMessage, 'id' | 'mamId'>;

type Page = {
  messages: Row[]
  isStart: boolean
};

type LoadedMessages = {
  stored: Row[]
  unsent: { id: string, hasFailed?: boolean, after?: string }[]
  syncedUntil?: string
  isAtStart: boolean
};

const MAX_UNSYNCED = 25;

const NOTHING_LOADED: LoadedMessages = {
  stored: [],
  unsent: [],
  isAtStart: false,
};

const placeFailed = (loaded: LoadedMessages): LoadedMessages => {
  const newest = _.last(loaded.stored)?.mamId ?? loaded.syncedUntil;
  const failed = _.takeWhile(loaded.unsent, 'hasFailed');

  return {
    ...loaded,
    unsent: loaded.unsent.map((message, i) => i < failed.length
      ? { ...message, after: message.after ?? newest }
      : message),
  };
};

const addStored = (loaded: LoadedMessages, messages: Row[]): LoadedMessages =>
  placeFailed({
    ...loaded,
    stored: _.sortBy(
      _.uniqBy([...loaded.stored, ...messages], 'mamId'), 'mamId'),
    unsent: _.differenceBy(loaded.unsent, messages, 'id'),
  });

const addNewestPage = (
  loaded: LoadedMessages,
  { messages, isStart }: Page,
): LoadedMessages => {
  const start = _.first(messages)?.mamId ?? '';
  const isContinuous = !isStart && start <= (loaded.syncedUntil ?? '');

  return addStored({
    ...loaded,
    stored: loaded.stored.filter(
      ({ mamId }) => isContinuous || mamId >= start),
    syncedUntil: _.last(messages)?.mamId ?? '',
    isAtStart: isStart || isContinuous && loaded.isAtStart,
  }, messages);
};

const addOlderPage = (
  loaded: LoadedMessages,
  { messages, isStart }: Page,
  before: string,
): LoadedMessages => loaded.stored[0]?.mamId === before
  ? { ...addStored(loaded, messages), isAtStart: isStart }
  : loaded;

const addSending = (loaded: LoadedMessages, id: string): LoadedMessages => ({
  ...loaded,
  unsent: [...loaded.unsent, { id }],
});

const failSending = (loaded: LoadedMessages, id: string): LoadedMessages =>
  placeFailed({
    ...loaded,
    unsent: loaded.unsent.map(
      (message) => message.id === id ? { id, hasFailed: true } : message),
  });

const isSyncDue = ({ stored, syncedUntil = '' }: LoadedMessages): boolean =>
  stored.filter(({ mamId }) => mamId > syncedUntil).length >= MAX_UNSYNCED;

const getMessageIds = (
  { stored, unsent, isAtStart }: LoadedMessages,
): string[] | null => {
  const messages = _.sortBy(
    [...stored, ...unsent],
    (message) => 'mamId' in message ? message.mamId : message.after,
  );

  return messages.length || isAtStart ? _.uniq(_.map(messages, 'id')) : null;
};

export {
  LoadedMessages,
  NOTHING_LOADED,
  addNewestPage,
  addOlderPage,
  addSending,
  addStored,
  failSending,
  getMessageIds,
  isSyncDue,
};
