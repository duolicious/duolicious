import { useCallback, useEffect, useState } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { listen, notify } from '../../events/events';
import { japi } from '../../api/api';
import { SOMETHING_WENT_WRONG, notifyIconToast } from '../toast';
import { TextFormModal } from './text-form-modal';

const showFeedbackModal = () => notify('open-feedback-modal');

const submitFeedback = async (message: string) => {
  const response = await japi('post', '/feedback', { message });

  if (response.status === 429) {
    return 'You’re doing that too much';
  }

  if (!response.ok) {
    return SOMETHING_WENT_WRONG;
  }

  notifyIconToast('Thanks for your feedback!', (color) =>
    <FontAwesomeIcon icon={faCheck} color={color} size={24} />
  );
};

const FeedbackModal = () => {
  const [isVisible, setIsVisible] = useState(false);

  const open = useCallback(() => setIsVisible(true), []);
  const close = useCallback(() => setIsVisible(false), []);

  useEffect(() => listen('open-feedback-modal', open), [open]);

  return (
    <TextFormModal
      visible={isVisible}
      title="What’s on your mind?"
      description={
        'Tell us what you like, what you don’t, or what you’d change. To ' +
        'report someone, use the Report button on their profile or in your ' +
        'chat with them.'
      }
      onClose={close}
      onSubmit={submitFeedback}
    />
  );
};

export {
  FeedbackModal,
  showFeedbackModal,
};
