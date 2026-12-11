import { useEffect, useRef } from 'react';
import { LIVENESS_PATH } from './liveness-path';
import type { LivenessPageProps, LivenessPageReady } from './liveness-page';

const isReady = (data: unknown): data is LivenessPageReady =>
  typeof data === 'object'
  && data !== null
  && 'type' in data
  && data.type === 'ready';

const LivenessFrame = <Message,>({
  props,
  onMessage,
}: {
  props: LivenessPageProps
  onMessage: (message: Message) => void
}) => {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const listener = (event: MessageEvent<Message | LivenessPageReady>) => {
      const page = frame.current?.contentWindow;
      if (!page || event.source !== page || event.origin !== location.origin) {
        return;
      }

      if (isReady(event.data)) {
        page.postMessage(props, location.origin);
      } else {
        onMessage(event.data);
      }
    };

    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [props, onMessage]);

  return (
    <iframe
      ref={frame}
      src={`/${LIVENESS_PATH}`}
      allow="camera"
      style={{ flex: 1, width: '100%', border: 'none' }}
    />
  );
};

export { LivenessFrame };
