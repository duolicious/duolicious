import { useEffect, useRef } from 'react';
import { LivenessViewProps } from './liveness-session';

const LivenessView = ({ onMessage, ...props }: LivenessViewProps) => {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let unmounted = false;

    import('./face-check').then(({ startFaceCheck }) => {
      if (!unmounted && container.current) {
        stop = startFaceCheck(container.current, props, onMessage);
      }
    });

    return () => {
      unmounted = true;
      stop?.();
    };
  }, []);

  return <div ref={container} style={{ display: 'flex', flex: 1 }} />;
};

export { LivenessView };
