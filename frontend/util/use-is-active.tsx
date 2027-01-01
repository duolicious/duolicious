import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

const useIsActive = (): boolean => {
  const [isActive, setIsActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (state) => setIsActive(state === 'active'),
    );

    return () => subscription.remove();
  }, []);

  return isActive;
};

export {
  useIsActive,
};
