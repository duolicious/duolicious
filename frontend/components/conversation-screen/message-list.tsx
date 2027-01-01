import {
  Fragment,
  RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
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

const isCloseToTop = ({ contentOffset }: NativeScrollEvent) =>
  contentOffset.y < 1;

const isAwayFromBottom = (
  { layoutMeasurement, contentOffset, contentSize }: NativeScrollEvent,
) => Math.abs(
  layoutMeasurement.height + contentOffset.y - contentSize.height) >= 1;

const MessageList = ({
  listRef,
  messageIds,
  personUuid,
  prospect,
  isAtStart,
  wasEmpty,
  loadOlder,
}: {
  listRef: RefObject<ScrollView | null>
  messageIds: string[]
  personUuid: string
  prospect: Prospect
  isAtStart: boolean
  wasEmpty: boolean
  loadOlder: (onBeforeAdding: () => void) => void
}) => {
  const { name, photoUuid } = prospect;
  const hasMessages = messageIds.length > 0;
  const uniqueMessageIds = _.uniq(messageIds);
  const lastMessageId = _.last(messageIds);

  const openedAtMessageId = useRef(lastMessageId);
  const hasFinishedFirstLoad = useRef(false);
  const scrollOffsetRef = useRef(0);
  const layoutHeightRef = useRef(0);
  const contentHeightRef = useRef(0);

  useLayoutEffect(() => {
    listRef.current?.scrollToEnd({ animated: false });
  }, []);

  // Scroll to end when a new message is added
  useEffect(() => {
    if (lastMessageId === openedAtMessageId.current) return;

    (async () => {
      await delay(500);
      listRef.current?.scrollToEnd({ animated: true });
    })();
  }, [lastMessageId]);

  const onScroll = useCallback((
    { nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    scrollOffsetRef.current = nativeEvent.contentOffset.y;
    layoutHeightRef.current = nativeEvent.layoutMeasurement.height;

    if (isCloseToTop(nativeEvent) && hasFinishedFirstLoad.current) {
      // Scrolling prevents the list from moving up to the newly added speech
      // bubbles and triggering another fetch
      loadOlder(() => listRef.current?.scrollTo({ y: 2, animated: false }));
    }

    if (isAwayFromBottom(nativeEvent)) {
      hasFinishedFirstLoad.current = true;
    }
  }, [loadOlder]);

  const onContentSizeChange = useCallback((_: number, contentHeight: number) => {
    const distanceToBottom =
      contentHeightRef.current -
      (scrollOffsetRef.current + layoutHeightRef.current);

    contentHeightRef.current = contentHeight;

    if (distanceToBottom < 100) {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, []);

  return (
    <ScrollView
      ref={listRef}
      onLayout={({ nativeEvent }) => {
        layoutHeightRef.current ||= nativeEvent.layout.height;
      }}
      onScroll={onScroll}
      onContentSizeChange={onContentSizeChange}
      scrollEventThrottle={0}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      contentContainerStyle={[styles.content, !hasMessages && styles.empty]}
    >
      {isAtStart &&
        <ConversationStart prospect={prospect} hasMessages={hasMessages} />
      }
      {uniqueMessageIds.map((messageId, i) => {
        const previousMessage = getMessage(uniqueMessageIds[i - 1])?.message;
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
              isLastMessage={i === uniqueMessageIds.length - 1}
              doRiseIn={wasEmpty && i === 0}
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
};
