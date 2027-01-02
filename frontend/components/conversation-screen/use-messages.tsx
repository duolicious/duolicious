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
  markDisplayed,
} from '../../chat/application-layer';
import {
  fetchConversationAndNotify,
  getMessage,
  messageEventKey,
  onReceiveMessageAndNotify,
  sendMessageAndNotify,
} from '../../chat/application-layer/hooks/message';
import {
  LoadedMessages,
  NOTHING_LOADED,
  addMessage,
  addNewestPage,
  addOlderPage,
  isAtStart,
} from '../../chat/application-layer/loaded-messages';
import { listen, useDerivedEvent } from '../../events/events';

const firstMamId = (messageIds: string[]): string => {
  for (const id of messageIds) {
    const message = getMessage(id)?.message;

    if (message && message.type !== 'typing' && message.mamId) {
      return message.mamId;
    }
  }

  return '';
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
  const [chat, setChat] = useState({ personUuid, loaded: NOTHING_LOADED });
  const [wasEmpty, setWasEmpty] = useState(false);
  const { loaded } = chat;
  const { messageIds } = loaded;
  const messageIdsRef = useRef(messageIds);
  const loadingBefore = useRef<string>(undefined);
  const isFocused = useMarkReadOnFocus(personUuid, _.last(messageIds));
  const hasSentMessage = useHasSentMessage(messageIds);

  // If the user navigates to the conversation screen via a deep link, but the
  // conversation screen was already open on a conversation with a different
  // person, then the screen should be cleared.
  if (chat.personUuid !== personUuid) {
    setChat(({ loaded }) =>
      ({ personUuid, loaded: { ...loaded, messageIds: null } }));
    setWasEmpty(false);
  }

  if (messageIds?.length === 0 && !wasEmpty) {
    setWasEmpty(true);
  }

  const update = useCallback((
    change: (loaded: LoadedMessages) => LoadedMessages,
  ) => setChat((chat) => chat.personUuid === personUuid
    ? { personUuid, loaded: change(chat.loaded) }
    : chat), [personUuid]);

  const send = useCallback((
    content: Parameters<typeof sendMessageAndNotify>[1],
    config?: Parameters<typeof sendMessageAndNotify>[2],
  ) => {
    if (!personUuid) return;

    const { id, status } = sendMessageAndNotify(personUuid, content, config);

    update((loaded) => addMessage(loaded, id));

    return status;
  }, [personUuid, update]);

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

      update((loaded) => addNewestPage(loaded, page));
    });
  }, [personUuid, isConnected, update]);

  useEffect(() => {
    if (!personUuid) return;

    return onReceiveMessageAndNotify(
      (message) => {
        if (message.type === 'typing') return;

        update((loaded) => addMessage(loaded, message.id));
      },
      personUuid,
      isFocused,
    );
  }, [personUuid, isFocused, update]);

  useLayoutEffect(() => listen<DeletedConversation>(
    EV_CONVERSATION_DELETED,
    (deleted) => {
      if (!deleted || deleted.personUuid !== personUuid) return;

      messageIdsRef.current = [];
      update((loaded) => ({ ...loaded, messageIds: [] }));
    },
  ), [personUuid, update]);

  const loadOlder = useCallback(async (onBeforeAdding: () => void) => {
    const before = firstMamId(messageIds ?? []);

    if (
      !personUuid ||
      !messageIds?.length ||
      messageIds[0] === loaded.oldestMessageId ||
      loadingBefore.current === before
    ) {
      return;
    }

    loadingBefore.current = before;

    const page = await fetchConversationAndNotify(personUuid, before);

    loadingBefore.current = undefined;

    if (
      page === 'timeout' ||
      messageIdsRef.current?.[0] !== messageIds[0]
    ) {
      return;
    }

    onBeforeAdding();

    update((loaded) => addOlderPage(loaded, page, messageIds[0]));
  }, [personUuid, loaded, messageIds, update]);

  return {
    messageIds,
    messageIdsRef,
    hasSentMessage,
    wasEmpty,
    isAtStart: isAtStart(loaded),
    send,
    sendTyping,
    loadOlder,
  };
};

export {
  useMessages,
};
