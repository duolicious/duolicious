import { useCallback, useEffect, useState } from 'react';
import { VerificationModalFrame } from './verification-modal-frame';
import { AgeCheckView } from '../verification/age-check-view';
import {
  listenAgeCheckUrl,
  notifyAgeCheckClosed,
} from '../verification/age-check';

const AgeCheckModal = () => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    return listenAgeCheckUrl((u) => setUrl(u ?? null));
  }, []);

  const onClose = useCallback(() => {
    setUrl(null);
    notifyAgeCheckClosed();
  }, []);

  if (!url) {
    return null;
  }

  return (
    <VerificationModalFrame onPressClose={onClose}>
      <AgeCheckView url={url} onDone={onClose} />
    </VerificationModalFrame>
  );
};

export {
  AgeCheckModal,
};
