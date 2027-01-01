import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import * as _ from 'lodash';
import {
  DeletedConversation,
  EV_CONVERSATION_DELETED,
  MESSAGES_PER_PAGE,
  markDisplayed,
} from '../../chat/application-layer';
import {
  fetchConversationAndNotify,
  getMessage,
  messageEventKey,
  onReceiveMessageAndNotify,
  sendMessageAndNotify,
} from '../../chat/application-layer/hooks/message';
import { listen, useDerivedEvent } from '../../events/events';

const mamIdOf = (messageId: string): string | undefined => {
  const message = getMessage(messageId)?.message;

  return message && message.type !== 'typing' ? message.mamId : undefined;
};

const insertInOrder = (messageIds: string[], messageId: string): string[] => {
  const index = 1 + _.findLastIndex(messageIds, (id) =>
    _.lt(mamIdOf(id), mamIdOf(messageId)));

  return [...messageIds.slice(0, index), messageId, ...messageIds.slice(index)];
};

const mergeNewestPage = (messageIds: string[], page: string[]): string[] => {
  const missing = _.difference(page, messageIds);
  const merged = missing.reduce(insertInOrder, messageIds);
  const mayLeaveGap = missing.length === MESSAGES_PER_PAGE;

  return mayLeaveGap ? _.dropWhile(merged, (id) => id !== page[0]) : merged;
};

const useHasSentMessage = (messageIds: string[] | null): boolean =>
  useDerivedEvent(
    messageEventKey(_.last(messageIds) ?? ''),
    () => (messageIds ?? []).some((id) => getMessage(id)?.status === 'sent'),
    [messageIds],
  );

const useMarkReadOnFocus = (
  personUuid: string | undefined,
  lastMessageId: string | undefined,
): boolean => {
  const [isFocused, setIsFocused] = useState(true);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const onFocus = () => {
      const message = getMessage(lastMessageId ?? '')?.message;

      if (personUuid && message && message.type !== 'typing') {
        markDisplayed(personUuid, message.id, null);
      }

      setIsFocused(true);
    };

    const onBlur = () => setIsFocused(false);

    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [personUuid, lastMessageId]);

  return isFocused;
};

const useMessages = (personUuid: string | undefined, isConnected: boolean) => {
  const [chat, setChat] = useState<{
    personUuid: string | undefined
    messageIds: string[] | null
  }>({ personUuid, messageIds: null });
  const [oldestMessageId, setOldestMessageId] = useState<string>();
  const [wasEmpty, setWasEmpty] = useState(false);
  const { messageIds } = chat;
  const messageIdsRef = useRef(messageIds);
  const isLoadingOlder = useRef(false);
  const isFocused = useMarkReadOnFocus(personUuid, _.last(messageIds));
  const hasSentMessage = useHasSentMessage(messageIds);

  // If the user navigates to the conversation screen via a deep link, but the
  // conversation screen was already open on a conversation with a different
  // person, then the screen should be cleared.
  if (chat.personUuid !== personUuid) {
    setChat({ personUuid, messageIds: null });
    setWasEmpty(false);
  }

  if (messageIds?.length === 0 && !wasEmpty) {
    setWasEmpty(true);
  }

  const isAtStart =
    messageIds !== null &&
    (messageIds.length < MESSAGES_PER_PAGE ||
      messageIds[0] === oldestMessageId);

  const update = useCallback((change: (messageIds: string[]) => string[]) =>
    setChat((chat) => chat.personUuid === personUuid
      ? { personUuid, messageIds: change(chat.messageIds ?? []) }
      : chat), [personUuid]);

  const add = useCallback((messageId: string) =>
    update((messageIds) => [...messageIds, messageId]), [update]);

  const send = useCallback((
    content: Parameters<typeof sendMessageAndNotify>[1],
    config?: Parameters<typeof sendMessageAndNotify>[2],
  ) => {
    if (!personUuid) return;

    const { id, status } = sendMessageAndNotify(personUuid, content, config);

    add(id);

    return status;
  }, [personUuid, add]);

  const sendTyping = useMemo(
    () => _.debounce(
      () => personUuid && sendMessageAndNotify(personUuid, { type: 'typing' }),
      1000,
      { leading: true, trailing: false, maxWait: 1000 },
    ),
    [personUuid],
  );

  useEffect(() => {
    messageIdsRef.current = messageIds;
  }, [messageIds]);

  useEffect(() => {
    if (!isConnected || !personUuid) return;

    fetchConversationAndNotify(personUuid).then((page) => {
      if (page === 'timeout') return;

      update((messageIds) => mergeNewestPage(messageIds, page));
    });
  }, [personUuid, isConnected, update]);

  useEffect(() => {
    if (!personUuid) return;

    return onReceiveMessageAndNotify(
      (message) => {
        if (message.type !== 'typing') add(message.id);
      },
      personUuid,
      isFocused,
    );
  }, [personUuid, isFocused, add]);

  useLayoutEffect(() => listen<DeletedConversation>(
    EV_CONVERSATION_DELETED,
    (deleted) => {
      if (!deleted || deleted.personUuid !== personUuid) return;

      messageIdsRef.current = [];
      update(() => []);
    },
  ), [personUuid, update]);

  const loadOlder = useCallback(async (onBeforeAdding: () => void) => {
    if (
      !personUuid ||
      !messageIds?.length ||
      messageIds[0] === oldestMessageId ||
      isLoadingOlder.current
    ) {
      return;
    }

    isLoadingOlder.current = true;

    const olderMessageIds = await fetchConversationAndNotify(
      personUuid,
      messageIds.map(mamIdOf).find(Boolean),
    );

    isLoadingOlder.current = false;

    if (
      olderMessageIds === 'timeout' ||
      messageIdsRef.current?.[0] !== messageIds[0]
    ) {
      return;
    }

    onBeforeAdding();

    update((current) => current[0] === messageIds[0]
      ? [...olderMessageIds, ...current]
      : current);

    if (!olderMessageIds.length) setOldestMessageId(messageIds[0]);
  }, [personUuid, messageIds, oldestMessageId, update]);

  return {
    messageIds,
    messageIdsRef,
    hasSentMessage,
    wasEmpty,
    isAtStart,
    send,
    sendTyping,
    loadOlder,
  };
};

export {
  useMessages,
};
