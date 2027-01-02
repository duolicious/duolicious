import * as _ from 'lodash';
import { StoredMessage } from './index';

type Row = Pick<StoredMessage, 'id' | 'mamId'>;

type Page = {
  messages: Row[]
  isStart: boolean
};

type LoadedMessages = {
  stored: Row[]
  unsent: { id: string, hasFailed?: boolean, idsAbove?: string[] }[]
  isAtStart: boolean
};

const NOTHING_LOADED: LoadedMessages = {
  stored: [],
  unsent: [],
  isAtStart: false,
};

const placeFailed = (loaded: LoadedMessages): LoadedMessages => {
  const messageIds = getMessageIds(loaded) ?? [];

  return {
    ...loaded,
    unsent: loaded.unsent.map((message) => {
      if (!message.hasFailed || message.idsAbove) return message;

      const idsAbove = _.takeWhile(messageIds, (id) => id !== message.id);

      return idsAbove.length || loaded.isAtStart
        ? { ...message, idsAbove }
        : message;
    }),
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
  const messageIds = unsent.reduce((ids, { id, idsAbove }) => {
    if (!idsAbove) return [...ids, id];

    const index = _.findLastIndex(
      ids, (otherId) => idsAbove.includes(otherId)) + 1;

    return index || isAtStart
      ? [...ids.slice(0, index), id, ...ids.slice(index)]
      : ids;
  }, _.uniq(_.map(stored, 'id')));

  return messageIds.length || isAtStart ? messageIds : null;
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
