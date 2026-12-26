import { useEffect } from 'react';
import { Platform } from 'react-native';

const useOnEscape = (onEscape: () => void) => {
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onEscape]);
};

export {
  useOnEscape,
};
