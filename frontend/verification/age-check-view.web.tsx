import { useEffect } from 'react';

const AgeCheckView = ({ url, onDone }: { url: string, onDone: () => void }) => {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin === new URL(url).origin &&
        event.data?.eventType === 'Verification.Result'
      ) {
        onDone();
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [url, onDone]);

  return (
    <iframe
      src={url}
      allow="camera"
      style={{ flex: 1, border: 'none', width: '100%' }}
    />
  );
};

export { AgeCheckView };
