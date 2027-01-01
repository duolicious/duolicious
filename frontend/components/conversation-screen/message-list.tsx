import { useLayoutEffect, useRef } from 'react';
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
import { ChatMessage, TypingIndicator } from './chat-message';
import { ConversationStart } from './conversation-start';
import { MessageDivider } from './message-divider';
import { Prospect } from './use-prospect';

const NEAR = 100;

const IS_WEB = Platform.OS === 'web';

const isFromCurrentUser = (messageId: string | undefined): boolean => {
  const message = getMessage(messageId ?? '')?.message;

  return !!message && message.type !== 'typing' && message.fromCurrentUser;
};

const MessageList = ({
  messageIds,
  personUuid,
  prospect,
  isAtStart,
  wasEmpty,
  loadOlder,
}: {
  messageIds: string[]
  personUuid: string
  prospect: Prospect
  isAtStart: boolean
  wasEmpty: boolean
  loadOlder: () => void
}) => {
  const { name, photoUuid } = prospect;
  const hasMessages = messageIds.length > 0;
  const uniqueMessageIds = _.uniq(messageIds);
  const newestMessageId = _.last(messageIds);

  const listRef = useRef<ScrollView>(null);
  const distanceFromNewest = useRef(0);

  useLayoutEffect(() => {
    if (
      isFromCurrentUser(newestMessageId) ||
      distanceFromNewest.current < NEAR
    ) {
      listRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [newestMessageId]);

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;

    distanceFromNewest.current = Math.abs(contentOffset.y);

    const distanceFromOldest =
      contentSize.height - layoutMeasurement.height - distanceFromNewest.current;

    if (distanceFromOldest < NEAR) loadOlder();
  };

  const rows = [
    isAtStart &&
      <View key="start" style={[styles.row, !hasMessages && styles.grow]}>
        <ConversationStart prospect={prospect} hasMessages={hasMessages} />
      </View>,
    ...uniqueMessageIds.map((messageId, i) => {
      const previousMessage = getMessage(uniqueMessageIds[i - 1])?.message;
      const message = getMessage(messageId)?.message;

      return (
        <View key={messageId} style={styles.row}>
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
        </View>
      );
    }),
    <View key="typing" style={[styles.row, styles.typingIndicator]}>
      <TypingIndicator personUuid={personUuid} avatarUuid={photoUuid} />
    </View>,
  ];

  return (
    <ScrollView
      {...{ isInvertedVirtualizedList: !IS_WEB }}
      removeClippedSubviews={Platform.OS === 'android'}
      ref={listRef}
      onScroll={onScroll}
      scrollEventThrottle={0}
      scrollsToTop={false}
      maintainVisibleContentPosition={{
        minIndexForVisible: 0,
        autoscrollToTopThreshold: NEAR,
      }}
      style={styles.list}
      contentContainerStyle={styles.content}
    >
      {IS_WEB ? rows : rows.reverse()}
    </ScrollView>
  );
};

const upsideDown = Platform.select({
  web: {},
  android: { transform: [{ scale: -1 }] },
  default: { transform: [{ scaleY: -1 }] },
});

const styles = StyleSheet.create({
  list: IS_WEB
    ? { flexBasis: 0, flexDirection: 'column-reverse' }
    : upsideDown,
  content: {
    flexGrow: 1,
    justifyContent: IS_WEB ? 'flex-start' : 'flex-end',
    [IS_WEB ? 'paddingTop' : 'paddingBottom']: 10,
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
    gap: 10,
  },
  row: {
    ...upsideDown,
    gap: 10,
  },
  grow: {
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
