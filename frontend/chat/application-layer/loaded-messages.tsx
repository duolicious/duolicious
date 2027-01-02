import * as _ from 'lodash';
import { MESSAGES_PER_PAGE } from './index';

type LoadedMessages = {
  messageIds: string[] | null
  oldestMessageId?: string
};

const NOTHING_LOADED: LoadedMessages = { messageIds: null };

const addMessage = (loaded: LoadedMessages, id: string): LoadedMessages => ({
  ...loaded,
  messageIds: [...(loaded.messageIds ?? []), id],
});

const addNewestPage = (
  loaded: LoadedMessages,
  page: string[],
): LoadedMessages => {
  const { messageIds } = loaded;
  const newest = _.last(page);

  return messageIds === null || newest && !messageIds.includes(newest)
    ? { ...loaded, messageIds: page }
    : loaded;
};

const addOlderPage = (
  { messageIds, oldestMessageId }: LoadedMessages,
  page: string[],
  firstMessageId: string,
): LoadedMessages => ({
  messageIds: messageIds?.[0] === firstMessageId
    ? [...page, ...messageIds]
    : messageIds,
  oldestMessageId: page.length ? oldestMessageId : firstMessageId,
});

const isAtStart = (
  { messageIds, oldestMessageId }: LoadedMessages,
): boolean => messageIds !== null &&
  (messageIds.length < MESSAGES_PER_PAGE || messageIds[0] === oldestMessageId);

export {
  LoadedMessages,
  NOTHING_LOADED,
  addMessage,
  addNewestPage,
  addOlderPage,
  isAtStart,
};
