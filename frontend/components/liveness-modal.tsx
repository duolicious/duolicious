import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Brightness from 'expo-brightness';
import { useAppTheme } from '../app-theme/app-theme';
import { VerificationModalFrame } from './verification-modal-frame';
import { LivenessView } from '../verification/liveness-view';
import {
  LivenessMessage,
  LivenessSession,
} from '../verification/liveness-session';
import {
  listenLivenessSession,
  notifyLivenessResult,
} from '../verification/liveness';

const useMaxBrightness = (isOn: boolean) => {
  useEffect(() => {
    if (!isOn || Platform.OS === 'web') {
      return;
    }

    const previous = Brightness.getBrightnessAsync().then(async (b) => {
      await Brightness.setBrightnessAsync(1);
      return b;
    });

    return () => {
      previous.then((b) => Platform.OS === 'android'
        ? Brightness.restoreSystemBrightnessAsync()
        : Brightness.setBrightnessAsync(b));
    };
  }, [isOn]);
};

const LivenessModal = () => {
  const [session, setSession] = useState<LivenessSession | null>(null);
  const { appThemeName } = useAppTheme();

  useEffect(() => {
    return listenLivenessSession((s) => setSession(s ?? null));
  }, []);

  useMaxBrightness(session !== null);

  if (!session) {
    return null;
  }

  const onMessage = (message: LivenessMessage) => {
    setSession(null);
    notifyLivenessResult({ ...message, sessionId: session.session_id });
  };

  return (
    <VerificationModalFrame onPressClose={() => onMessage({ type: 'cancel' })}>
      <LivenessView
        session={session}
        themeName={appThemeName}
        onMessage={onMessage}
      />
    </VerificationModalFrame>
  );
};

export {
  LivenessModal,
};
