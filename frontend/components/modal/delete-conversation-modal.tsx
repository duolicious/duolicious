import { useEffect, useState } from 'react';
import { listen, notify } from '../../events/events';
import {
  deleteConversation,
  getIsSkipped,
  postSkipped,
} from '../../hide-and-block/hide-and-block';
import { CheckBoxCard } from '../check-box';
import { SomethingWentWrongToast } from '../toast';
import { ChoiceModal } from './choice-modal';

const EV_OPEN_DELETE_CONVERSATION_MODAL = 'open-delete-conversation-modal';

type DeleteConversationModalData = {
  personUuid: string
  name: string | undefined
  isAvailableUser: boolean
  onDeleted: () => void
};

const openDeleteConversationModal = (data: DeleteConversationModalData) =>
  notify<DeleteConversationModalData>(EV_OPEN_DELETE_CONVERSATION_MODAL, data);

const DeleteConversationModal = () => {
  const [data, setData] = useState<DeleteConversationModalData | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isSkipped, setIsSkipped] = useState(false);
  const [alsoSkip, setAlsoSkip] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => listen<DeleteConversationModalData>(
    EV_OPEN_DELETE_CONVERSATION_MODAL,
    (data) => {
      if (!data) return;

      setData(data);
      setIsSkipped(getIsSkipped(data.personUuid));
      setAlsoSkip(true);
      setIsVisible(true);
    },
  ), []);

  const name = data?.name ?? 'this person';
  const sentenceName = data?.name ?? 'This person';
  const canSkip = !!data?.isAvailableUser && !isSkipped;
  const willSkip = canSkip && alsoSkip;

  const message =
    canSkip ?
      `It’ll be gone from your inbox for good. ${sentenceName} will keep their copy.` :
    isSkipped ?
      `It’ll be gone from your archive for good. ${sentenceName} will stay skipped.` :
      'It’ll be gone from your archive for good.';

  const onPressDelete = async () => {
    if (!data) return;

    setIsLoading(true);
    const ok = willSkip
      ? await postSkipped(data.personUuid, true, { alsoDelete: true })
      : await deleteConversation(data.personUuid);
    setIsLoading(false);

    if (!ok) {
      notify<React.FC>('toast', SomethingWentWrongToast);
      return;
    }

    setIsVisible(false);

    if (!willSkip) {
      data.onDeleted();
    }
  };

  return (
    <ChoiceModal
      visible={isVisible}
      title="Delete this conversation?"
      message={message}
      primaryLabel={willSkip ? 'Delete and skip' : 'Delete'}
      primaryColor="#e91010"
      isPrimaryLoading={isLoading}
      onPressPrimary={onPressDelete}
      secondaryLabel="Cancel"
      onPressSecondary={() => setIsVisible(false)}
    >
      {canSkip &&
        <CheckBoxCard
          title={`Skip ${name} too`}
          description={alsoSkip
            ? 'They won’t be able to see your profile or message you'
            : `If ${name} messages you again, a new conversation will start`
          }
          value={alsoSkip}
          onValueChange={setAlsoSkip}
        />
      }
    </ChoiceModal>
  );
};

export {
  DeleteConversationModal,
  openDeleteConversationModal,
};
