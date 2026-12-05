import { useCallback, useEffect, useState } from 'react';
import { faCheck } from '@fortawesome/free-solid-svg-icons/faCheck';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { listen, notify } from '../../events/events';
import { japi } from '../../api/api';
import { notifyIconToast } from '../toast';
import { TextFormModal } from './text-form-modal';

const showFeedbackModal = () => notify('open-feedback-modal');

const submitFeedback = async (message: string) => {
  const ok = (await japi('post', '/feedback', { message })).ok;

  if (ok) {
    notifyIconToast('Thanks for your feedback!', (color) =>
      <FontAwesomeIcon icon={faCheck} color={color} size={24} />
    );
  }

  return ok;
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
