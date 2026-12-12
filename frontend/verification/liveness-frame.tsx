import { useEffect, useRef, useState } from 'react';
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
  const [channel] = useState(() => new MessageChannel());

  useEffect(() => {
    const listener = (event: MessageEvent<Message>) => onMessage(event.data);
    channel.port1.addEventListener('message', listener);
    channel.port1.start();
    return () => channel.port1.removeEventListener('message', listener);
  }, [onMessage]);

  useEffect(() => {
    const listener = (event: MessageEvent<unknown>) => {
      const page = frame.current?.contentWindow;
      if (page && event.origin === location.origin && isReady(event.data)) {
        page.postMessage(props, location.origin, [channel.port2]);
      }
    };

    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [props]);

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
