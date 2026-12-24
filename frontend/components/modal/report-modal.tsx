import {
  useCallback,
  useEffect,
  useState,
} from 'react';
import { RED } from '../../constants/constants';
import { listen } from '../../events/events';
import { postSkipped } from '../../hide-and-block/hide-and-block';
import { CheckBoxWithDescription } from '../check-box';
import { TextFormModal } from './text-form-modal';
import { SOMETHING_WENT_WRONG } from '../toast';

type ReportModalInitialData = {
  name: string
  personUuid: string
  context: string
  canDeleteConversation?: boolean
};

const ReportModal = () => {
  const [data, setData] = useState<ReportModalInitialData>({
    name: '',
    personUuid: '',
    context: '',
  });
  const [isVisible, setIsVisible] = useState(false);
  const [alsoDelete, setAlsoDelete] = useState(false);

  const close = useCallback(() => setIsVisible(false), []);

  const submitReport = useCallback(async (reportText: string) => {
    const ok = await postSkipped(
      data.personUuid,
      true,
      {
        reportReason: `${data.context.slice(0, 7999)}\n${reportText}`,
        alsoDelete,
      },
    );

    return ok ? undefined : SOMETHING_WENT_WRONG;
  }, [data, alsoDelete]);

  const openReportModal = useCallback((data: ReportModalInitialData) => {
    if (!data.name) return;
    if (!data.context) return;

    setData(data);
    setAlsoDelete(false);
    setIsVisible(true);
  }, []);

  useEffect(() => {
    return listen('open-report-modal', openReportModal);
  }, [openReportModal]);

  return (
    <TextFormModal
      visible={isVisible}
      title="What would you like to report?"
      description={
        `Please include as much detail as possible. We won’t tell ` +
        `${data.name} you reported them.`
      }
      submitColor={RED}
      onClose={close}
      onSubmit={submitReport}
    >
      {data.canDeleteConversation &&
        <CheckBoxWithDescription
          title="Delete the conversation too"
          description="Our moderators will still get the messages"
          value={alsoDelete}
          onValueChange={setAlsoDelete}
        />
      }
    </TextFormModal>
  );
}

export {
  ReportModal,
  ReportModalInitialData,
};
