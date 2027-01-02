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
  onReceiveMessageAndNotify,
  sendMessageAndNotify,
} from '../../chat/application-layer/hooks/message';
import {
  LoadedMessages,
  NOTHING_LOADED,
  addNewestPage,
  addOlderPage,
  addSending,
  addStored,
  failSending,
  getMessageIds,
} from '../../chat/application-layer/loaded-messages';
import { listen } from '../../events/events';

const mamIdOf = (messageId: string): string | undefined => {
  const message = getMessage(messageId)?.message;

  return message && message.type !== 'typing' ? message.mamId : undefined;
};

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
  const messageIds = useMemo(() => getMessageIds(loaded), [loaded]);
  const messageIdsRef = useRef(messageIds);
  const loadingBefore = useRef<string>(undefined);
  const isFocused = useMarkReadOnFocus(personUuid, _.last(messageIds));

  // If the user navigates to the conversation screen via a deep link, but the
  // conversation screen was already open on a conversation with a different
  // person, then the screen should be cleared.
  if (chat.personUuid !== personUuid) {
    setChat({ personUuid, loaded: NOTHING_LOADED });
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

  const loadNewest = useCallback(() => {
    if (!personUuid) return;

    fetchConversationAndNotify(personUuid).then((page) => {
      if (page === 'timeout') return;

      update((loaded) => addNewestPage(loaded, page));
    });
  }, [personUuid, update]);

  const send = useCallback((
    content: Parameters<typeof sendMessageAndNotify>[1],
    config?: Parameters<typeof sendMessageAndNotify>[2],
  ) => {
    if (!personUuid) return;

    let isDeleted = false;
    const unlisten = listen<DeletedConversation>(
      EV_CONVERSATION_DELETED,
      (deleted) => { isDeleted ||= deleted?.personUuid === personUuid; },
    );
    const { id, status } = sendMessageAndNotify(personUuid, content, config);

    update((loaded) => addSending(loaded, id));

    status.then(() => {
      const mamId = mamIdOf(id);

      unlisten();

      if (mamId && isDeleted) {
        loadNewest();
        return;
      }

      update((loaded) => mamId
        ? addStored(loaded, [{ id, mamId }])
        : failSending(loaded, id));
    });

    return status;
  }, [personUuid, update, loadNewest]);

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
    if (isConnected) loadNewest();
  }, [isConnected, loadNewest]);

  useEffect(() => {
    if (!personUuid) return;

    return onReceiveMessageAndNotify(
      (message) => {
        if (message.type === 'typing') return;

        update((loaded) => addStored(loaded, [message]));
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
      update(() =>
        addNewestPage(NOTHING_LOADED, { messages: [], isStart: true }));
    },
  ), [personUuid, update]);

  const loadOlder = useCallback(async (onBeforeAdding: () => void) => {
    const before = loaded.stored[0]?.mamId ?? '';

    if (
      !personUuid ||
      loaded.isAtStart ||
      loadingBefore.current === before
    ) {
      return;
    }

    loadingBefore.current = before;

    const page = await fetchConversationAndNotify(personUuid, before);

    loadingBefore.current = undefined;

    if (page === 'timeout') return;

    if (messageIdsRef.current?.[0] === messageIds?.[0]) onBeforeAdding();

    update((loaded) => before
      ? addOlderPage(loaded, page, before)
      : addNewestPage(loaded, page));
  }, [personUuid, loaded, messageIds, update]);

  return {
    messageIds,
    messageIdsRef,
    hasSentMessage: loaded.stored.length > 0,
    wasEmpty,
    isAtStart: loaded.isAtStart,
    send,
    sendTyping,
    loadOlder,
  };
};

export {
  useMessages,
};
