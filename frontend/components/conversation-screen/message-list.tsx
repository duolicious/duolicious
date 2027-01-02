import {
  Fragment,
  RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import * as _ from 'lodash';
import { getMessage } from '../../chat/application-layer/hooks/message';
import { delay } from '../../util/util';
import { ChatMessage, TypingIndicator } from './chat-message';
import { ConversationStart } from './conversation-start';
import { MessageDivider } from './message-divider';
import { Prospect } from './use-prospect';

const useScrollState = () => useRef({
  hasFinishedFirstLoad: false,
  offset: 0,
  layoutMeasurement: { height: 0 },
  contentHeight: 0,
});

const isCloseToTop = ({ contentOffset }: NativeScrollEvent) =>
  contentOffset.y < 1;

const isAwayFromBottom = (
  { layoutMeasurement, contentOffset, contentSize }: NativeScrollEvent,
) => Math.abs(
  layoutMeasurement.height + contentOffset.y - contentSize.height) >= 1;

const MessageList = ({
  listRef,
  scrollStateRef,
  messageIds,
  personUuid,
  prospect,
  isAtStart,
  wasEmpty,
  loadOlder,
}: {
  listRef: RefObject<ScrollView | null>
  scrollStateRef: ReturnType<typeof useScrollState>
  messageIds: string[]
  personUuid: string
  prospect: Prospect
  isAtStart: boolean
  wasEmpty: boolean
  loadOlder: (onBeforeAdding: () => void) => void
}) => {
  const { name, photoUuid } = prospect;
  const hasMessages = messageIds.length > 0;

  const shownMessageIds = useRef(messageIds);
  const isFollowing = useRef(true);

  useLayoutEffect(() => {
    listRef.current?.scrollToEnd({ animated: false });
  }, []);

  useLayoutEffect(() => {
    const hasScrolled = scrollStateRef.current.layoutMeasurement.height > 0;

    if (!hasScrolled) scrollStateRef.current.contentHeight = 0;
  }, [messageIds.length]);

  // Scroll to end when a new message is added
  useLayoutEffect(() => {
    const shown = shownMessageIds.current;
    const lastSentId = _.findLast(
      messageIds, (id) => getMessage(id)?.status === 'sent');
    const newestIds = _.compact([lastSentId, _.last(messageIds)]);
    const hasNew = _.difference(newestIds, shown).length > 0;
    const hasMoved = !_.isEqual(
      _.intersection(shown, messageIds), _.intersection(messageIds, shown));

    shownMessageIds.current = messageIds;

    if (!hasNew && !(hasMoved && isFollowing.current)) return;

    if (!hasNew) listRef.current?.scrollToEnd({ animated: false });

    (async () => {
      await delay(500);
      isFollowing.current = true;
      listRef.current?.scrollToEnd({ animated: true });
    })();
  }, [messageIds]);

  const onScroll = useCallback((
    { nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    isFollowing.current = !isAwayFromBottom(nativeEvent) ||
      isFollowing.current &&
      nativeEvent.contentOffset.y >= scrollStateRef.current.offset;
    scrollStateRef.current.offset = nativeEvent.contentOffset.y;
    scrollStateRef.current.layoutMeasurement = nativeEvent.layoutMeasurement;

    if (
      isCloseToTop(nativeEvent) &&
      scrollStateRef.current.hasFinishedFirstLoad
    ) {
      // Scrolling prevents the list from moving up to the newly added speech
      // bubbles and triggering another fetch
      loadOlder(() => listRef.current?.scrollTo({ y: 2, animated: false }));
    }

    if (isAwayFromBottom(nativeEvent)) {
      scrollStateRef.current.hasFinishedFirstLoad = true;
    }
  }, [loadOlder]);

  const onContentSizeChange = useCallback((_: number, contentHeight: number) => {
    const { offset, layoutMeasurement } = scrollStateRef.current;
    const distanceToBottom =
      scrollStateRef.current.contentHeight - (offset + layoutMeasurement.height);

    scrollStateRef.current.contentHeight = contentHeight;

    if (distanceToBottom < 100) {
      listRef.current?.scrollToEnd({
        animated: Platform.OS !== 'web' || layoutMeasurement.height > 0,
      });
    }
  }, []);

  return (
    <ScrollView
      ref={listRef}
      onScroll={onScroll}
      onContentSizeChange={onContentSizeChange}
      scrollEventThrottle={0}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      contentContainerStyle={[styles.content, !hasMessages && styles.empty]}
    >
      {isAtStart &&
        <ConversationStart prospect={prospect} hasMessages={hasMessages} />
      }
      {messageIds.map((messageId, i) => {
        const previousMessage = getMessage(messageIds[i - 1])?.message;
        const message = getMessage(messageId)?.message;

        return (
          <Fragment key={messageId}>
            {previousMessage && message &&
              <MessageDivider
                previousMessage={previousMessage}
                message={message}
              />
            }
            <ChatMessage
              messageId={messageId}
              personUuid={personUuid}
              name={name}
              avatarUuid={photoUuid}
              isLastMessage={i === messageIds.length - 1}
              doRiseIn={wasEmpty && messageIds.length === 1}
            />
          </Fragment>
        );
      })}
      <View style={styles.typingIndicator}>
        <TypingIndicator personUuid={personUuid} avatarUuid={photoUuid} />
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingTop: 10,
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
    gap: 10,
  },
  empty: {
    justifyContent: 'center',
    alignItems: 'center',
    flexGrow: 1,
  },
  typingIndicator: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
});

export {
  MessageList,
  useScrollState,
};
