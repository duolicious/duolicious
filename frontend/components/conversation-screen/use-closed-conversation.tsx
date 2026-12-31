import { useCallback, useLayoutEffect, useState } from 'react';
import Trash2 from 'react-native-feather/lib/Trash2';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  DeletedConversation,
  EV_CONVERSATION_DELETED,
} from '../../chat/application-layer';
import { listen } from '../../events/events';
import { useSkipped } from '../../hide-and-block/hide-and-block';
import type { RootParamList } from '../../navigation/linking';
import { notifyIconToast } from '../toast';

type ClosedConversationOutcome =
  | 'skipped'
  | 'reported'
  | 'deleted'
  | 'deleted and skipped'
  | 'deleted and reported';

const getClosedConversationOutcome = ({ isDeleted, isSkipped, justSkipped }: {
  isDeleted: boolean
  isSkipped: boolean
  justSkipped: 'skipped' | 'reported' | null
}): ClosedConversationOutcome | null => {
  if (!isSkipped) return isDeleted ? 'deleted' : null;
  if (!isDeleted) return justSkipped;

  return justSkipped === 'reported'
    ? 'deleted and reported'
    : 'deleted and skipped';
};

const useClosedConversation = ({
  handle,
  personUuid,
  hasMessages,
  showInboxPanel,
  navigation,
  clearDraft,
}: {
  handle: string
  personUuid: string | undefined
  hasMessages: boolean
  showInboxPanel: boolean
  navigation: NativeStackNavigationProp<RootParamList>
  clearDraft: () => void
}) => {
  const [closedHandle, setClosedHandle] = useState(handle);
  const [isDeleted, setIsDeleted] = useState(false);
  const [justSkipped, setJustSkipped] =
    useState<'skipped' | 'reported' | null>(null);

  if (closedHandle !== handle) {
    setClosedHandle(handle);
    setIsDeleted(false);
    setJustSkipped(null);
  }

  useLayoutEffect(() => listen<DeletedConversation>(
    EV_CONVERSATION_DELETED,
    (deleted) => {
      if (!deleted || deleted.personUuid !== personUuid) return;

      clearDraft();

      if (showInboxPanel) {
        setIsDeleted(true);
        setJustSkipped(deleted.justSkipped ?? null);
      } else if (navigation.isFocused()) {
        notifyIconToast(
          'Conversation deleted',
          (color) => <Trash2 stroke={color} height={20} width={20} />,
        );
        navigation.popToTop();
      }
    },
  ), [personUuid, showInboxPanel, navigation, clearDraft]);

  const onPostSkip = useCallback((wasReported: boolean) => {
    if (showInboxPanel) {
      setJustSkipped(wasReported ? 'reported' : 'skipped');
    } else if (navigation.isFocused()) {
      navigation.popToTop();
    }
  }, [showInboxPanel, navigation]);

  const { isSkipped } = useSkipped(personUuid, onPostSkip);

  const isJustDeleted = isDeleted && !hasMessages;

  return {
    isSkipped,
    isJustDeleted,
    closedOutcome: getClosedConversationOutcome({
      isDeleted: isJustDeleted,
      isSkipped,
      justSkipped,
    }),
    onUndoSkip: useCallback(() => setIsDeleted(false), []),
  };
};

export {
  ClosedConversationOutcome,
  useClosedConversation,
};
