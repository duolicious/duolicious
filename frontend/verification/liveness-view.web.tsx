import { useEffect, useRef } from 'react';
import { LIVENESS_PATH } from './liveness-path';
import { LivenessViewProps } from './liveness-session';

const LivenessView = ({ onMessage, ...props }: LivenessViewProps) => {
  const iframe = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const onWindowMessage = (event: MessageEvent<string>) => {
      if (event.source === iframe.current?.contentWindow) {
        onMessage(JSON.parse(event.data));
      }
    };

    window.addEventListener('message', onWindowMessage);
    return () => window.removeEventListener('message', onWindowMessage);
  }, [onMessage]);

  return (
    <iframe
      ref={iframe}
      src={`/${LIVENESS_PATH}`}
      data-liveness={JSON.stringify(props)}
      allow="camera"
      style={{ flex: 1, border: 'none' }}
    />
  );
};

export { LivenessView };
