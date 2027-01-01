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

type ClosedState = {
  handle: string
  isDeleted: boolean
  justSkipped: 'skipped' | 'reported' | null
};

const openState = (handle: string): ClosedState =>
  ({ handle, isDeleted: false, justSkipped: null });

const getClosedConversationOutcome = ({ isDeleted, isSkipped, justSkipped }: {
  isDeleted: boolean
  isSkipped: boolean
  justSkipped: ClosedState['justSkipped']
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
  const [state, setState] = useState(() => openState(handle));

  if (state.handle !== handle) {
    setState(openState(handle));
  }

  useLayoutEffect(() => listen<DeletedConversation>(
    EV_CONVERSATION_DELETED,
    (deleted) => {
      if (!deleted || deleted.personUuid !== personUuid) return;

      clearDraft();

      if (showInboxPanel) {
        setState({
          handle,
          isDeleted: true,
          justSkipped: deleted.justSkipped ?? null,
        });
      } else if (navigation.isFocused()) {
        notifyIconToast(
          'Conversation deleted',
          (color) => <Trash2 stroke={color} height={20} width={20} />,
        );
        navigation.popToTop();
      }
    },
  ), [handle, personUuid, showInboxPanel, navigation, clearDraft]);

  const onPostSkip = useCallback((wasReported: boolean) => {
    if (showInboxPanel) {
      setState((state) => ({
        ...state,
        handle,
        justSkipped: wasReported ? 'reported' : 'skipped',
      }));
    } else if (navigation.isFocused()) {
      navigation.popToTop();
    }
  }, [handle, showInboxPanel, navigation]);

  const { isSkipped } = useSkipped(personUuid, onPostSkip);

  const isJustDeleted = state.isDeleted && !hasMessages;

  return {
    isSkipped,
    isJustDeleted,
    closedOutcome: getClosedConversationOutcome({
      isDeleted: isJustDeleted,
      isSkipped,
      justSkipped: state.justSkipped,
    }),
    onUndoSkip: useCallback(
      () => setState((state) => ({ ...state, isDeleted: false })), []),
  };
};

export {
  ClosedConversationOutcome,
  useClosedConversation,
};
