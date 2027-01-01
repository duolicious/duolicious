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
  isAtStart: boolean
};

const NOTHING_LOADED: LoadedMessages = {
  stored: [],
  unsent: [],
  isAtStart: false,
};

const placeFailed = (loaded: LoadedMessages): LoadedMessages => {
  const newest = _.last(loaded.stored)?.mamId
    ?? (loaded.isAtStart ? '' : undefined);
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
  const newest = _.last(messages);
  const isUpToDate = !!newest &&
    _.some([...loaded.stored, ...loaded.unsent], { id: newest.id });

  return addStored({
    ...loaded,
    stored: loaded.stored.filter(
      ({ mamId }) => isUpToDate || mamId > (newest?.mamId ?? '')),
    isAtStart: isStart || isUpToDate && loaded.isAtStart,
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
};
