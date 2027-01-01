import {
  useLayoutEffect,
  useState,
} from 'react';
import {
  listen,
  notify,
  lastEvent,
} from '../../../events/events';

import {
  MESSAGES_PER_PAGE,
  Message,
  MessageStatus,
  StoredMessage,
  fetchConversation,
  onReceiveMessage,
  sendMessage,
} from '../index';
import { getRandomString } from '../../../random/string';
import { assertNever } from '../../../util/util';
import { seedPartnerAnswer, questionCardToFields } from './partner-answer';
import { QuoteCard } from '../../../components/conversation-screen/quote';

type UseMessage =
  | { status: 'not unique', message: Message, usedCount: number }
  | { status: Exclude<MessageStatus, 'not unique'>, message: Message };

const messageEventKey = (messageId: string) => {
  return `use-message-${messageId}`;
};

const notifyMessage = (message: UseMessage) => {
  notify<UseMessage>(messageEventKey(message.message.id), message);
};

const getMessage = (messageId: string) => {
  return lastEvent<UseMessage>(messageEventKey(messageId)) ?? null;
};

const useMessage = (messageId: string): UseMessage | null => {
  const key = messageEventKey(messageId);

  const [message, setMessage] = useState<UseMessage | null>(lastEvent(key) ?? null);

  useLayoutEffect(() => {
    return listen<UseMessage>(
      key,
      (newMessage) => setMessage(newMessage ?? null),
      true
    );
  }, [key]);

  return message;
};

const sendMessageAndNotify = (
  recipientPersonUuid: string,
  content: {
    type: 'chat-text',
    text: string,
    questionCard?: QuoteCard,
  } | {
    type: 'chat-audio',
    audioBase64: string,
  } | {
    type: 'typing',
  },
  config?: {
    numTries?: number,
    timeoutMs?: number,
  }
): { id: string, status: Promise<MessageStatus> } => {
  const id = getRandomString(40);

  if (content.type === 'chat-text' && content.questionCard !== undefined) {
    // The feed item's copy of the recipient's answer, so the sender's own
    // card renders immediately; the server's copy takes over from the next
    // fetch or live update
    seedPartnerAnswer(
      recipientPersonUuid,
      content.questionCard.questionId,
      content.questionCard.subjectAnswer,
    );
  }

  const initialMessage: Message = (() => {
    switch (content.type) {
      case 'chat-text':
        return {
          type: 'chat-text',
          from: '',
          to: '',
          id,
          text: content.text,
          timestamp: new Date(),
          fromCurrentUser: true,
          ...(content.questionCard !== undefined
            ? questionCardToFields(content.questionCard) : {}),
        };
      case 'chat-audio':
        return {
          type: 'chat-audio',
          from: '',
          to: '',
          id,
          audioUuid: '',
          timestamp: new Date(),
          fromCurrentUser: true,
        };
      case 'typing':
        return {
          type: 'typing',
          from: '',
          to: '',
          id,
        };
      default:
        return assertNever(content);
    }
  })();

  notifyMessage({ status: 'sending', message: initialMessage });

  const status = (async () => {
    const response = await sendMessage(
      recipientPersonUuid,
      content,
      id,
      config,
    );

    const message = response.message ?? initialMessage;

    if (response.status === 'not unique') {
      notifyMessage({ status: 'not unique', message, usedCount: response.usedCount });
    } else {
      notifyMessage({ status: response.status, message });
    }

    return response.status;
  })();

  return { id, status };
};

const fetchConversationAndNotify = async (
  withPersonUuid: string,
  beforeId: string = '',
): Promise<{ messages: StoredMessage[], isStart: boolean } | 'timeout'> => {
  const messages = await fetchConversation(withPersonUuid, beforeId);

  if (messages === 'timeout') {
    return messages;
  }

  for (const message of messages) {
    notifyMessage({ status: 'sent', message });
  }

  return { messages, isStart: messages.length < MESSAGES_PER_PAGE };
};

const onReceiveMessageAndNotify: typeof onReceiveMessage = (
  callback,
  otherPersonUuid,
  doMarkDisplayed,
) => {
  return onReceiveMessage(
    (message) => {
      notifyMessage({ status: 'sent', message });
      callback?.(message);
    },
    otherPersonUuid,
    doMarkDisplayed
  );
};

export {
  fetchConversationAndNotify,
  getMessage,
  onReceiveMessageAndNotify,
  sendMessageAndNotify,
  useMessage,
};
