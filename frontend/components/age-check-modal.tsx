import { useCallback, useEffect, useState } from 'react';
import { useAppTheme } from '../app-theme/app-theme';
import { VerificationModalFrame } from './verification-modal-frame';
import { AgeCheckView } from '../verification/age-check-view';
import {
  AgeCheckMessage,
  AgeCheckSession,
} from '../verification/age-check-session';
import {
  claimAgeCheck,
  listenAgeCheckSession,
  notifyAgeCheckClosed,
} from '../verification/age-check';

const AgeCheckModal = () => {
  const [session, setSession] = useState<AgeCheckSession | null>(null);
  const { appThemeName } = useAppTheme();

  useEffect(() => {
    return listenAgeCheckSession((s) => setSession(s ?? null));
  }, []);

  const onClose = useCallback(() => {
    setSession(null);
    notifyAgeCheckClosed();
  }, []);

  const onMessage = useCallback((message: AgeCheckMessage) => {
    if (message.type === 'claim') {
      claimAgeCheck(message.claimToken);
    }

    if (message.type === 'done') {
      onClose();
    }
  }, [onClose]);

  if (!session) {
    return null;
  }

  return (
    <VerificationModalFrame onPressClose={onClose}>
      <AgeCheckView
        session={session}
        themeName={appThemeName}
        onMessage={onMessage}
      />
    </VerificationModalFrame>
  );
};

export {
  AgeCheckModal,
};
