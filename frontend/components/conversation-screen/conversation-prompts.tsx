import { RefObject, useEffect, useRef } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { MESSAGES_PER_PAGE } from '../../chat/application-layer';
import { useConversation } from '../../chat/application-layer/hooks/conversation';
import { getMessage } from '../../chat/application-layer/hooks/message';
import { getIsSkipped } from '../../hide-and-block/hide-and-block';
import { isMutualConversation, maybeRequestReview } from '../../store-review/store-review';
import { possessive } from '../../util/util';
import { offerNotificationsOnce } from '../modal/notification-offer-modal';
import { maybeShowSatisfactionSurvey } from '../modal/satisfaction-survey-modal';

const MAX_MS_SINCE_INTRO_REPLY = 24 * 60 * 60 * 1000;

const MIN_HIGH_MATCH_PERCENTAGE = 80;

const MIN_MESSAGES_IN_LONG_SITTING = 10;

const offerNotificationsAfterSending = (name: string | undefined) =>
  offerNotificationsOnce({
    title: name ? `Know when ${name} replies` : 'Know when they reply',
    message: `${name ?? 'They'} might reply while you’re away.`,
  });

const useOfferNotificationsOnReceivedMessage = (
  personUuid: string | undefined,
  messageIds: string[] | null,
) => {
  const isFocused = useIsFocused();
  const conversation = useConversation(personUuid ?? '');
  const name = conversation && !conversation.hidden ? conversation.name : null;

  const hasReceivedMessage = (messageIds ?? []).some((id) => {
    const message = getMessage(id)?.message;
    return message !== undefined &&
      message.type !== 'typing' &&
      !message.fromCurrentUser;
  });

  useEffect(() => {
    if (isFocused && hasReceivedMessage && name) {
      offerNotificationsOnce({
        title: `Don’t miss ${possessive(name)} next message`,
        message: `${name} might message you again while you’re away.`,
      });
    }
  }, [isFocused, hasReceivedMessage, name]);
};

const usePromptsOnLeaving = (
  personUuid: string | undefined,
  messageIdsRef: RefObject<string[] | null>,
) => {
  const conversation = useConversation(personUuid ?? '');
  const matchPercentageRef = useRef(0);

  useEffect(() => {
    matchPercentageRef.current = conversation?.matchPercentage ?? 0;
  }, [conversation]);

  useEffect(() => {
    const openedAt = Date.now();

    return () => {
      if (getIsSkipped(personUuid)) return;

      const messages = (messageIdsRef.current ?? []).flatMap((id) => {
        const m = getMessage(id);
        return m?.status === 'sent' && m.message.type !== 'typing'
          ? [m.message]
          : [];
      });

      const sent = messages.filter((m) => m.fromCurrentUser);

      const isHighMatchIntroReply =
        messages.length < MESSAGES_PER_PAGE &&
        messages[0]?.fromCurrentUser === false &&
        sent.length > 0 &&
        Date.now() - sent[0].timestamp.getTime() < MAX_MS_SINCE_INTRO_REPLY &&
        matchPercentageRef.current >= MIN_HIGH_MATCH_PERCENTAGE;

      const isLongSitting = sent
        .filter((m) => m.timestamp.getTime() >= openedAt)
        .length >= MIN_MESSAGES_IN_LONG_SITTING;

      if (isMutualConversation(messages)) {
        maybeRequestReview(1000);
        maybeShowSatisfactionSurvey('mutual conversation');
        maybeShowSatisfactionSurvey('new member mutual conversation');
      }
      if (isHighMatchIntroReply) {
        maybeShowSatisfactionSurvey('high match intro reply');
      }
      if (isLongSitting) {
        maybeShowSatisfactionSurvey('long sitting');
      }
    };
  }, [personUuid]);
};

export {
  offerNotificationsAfterSending,
  useOfferNotificationsOnReceivedMessage,
  usePromptsOnLeaving,
};
