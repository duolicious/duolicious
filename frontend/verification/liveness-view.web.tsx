import { lazy, Suspense } from 'react';
import { LivenessViewProps } from './liveness-session';

const LivenessDetector = lazy(() => import('./liveness-detector'));

const LivenessView = (props: LivenessViewProps) => (
  <Suspense>
    <LivenessDetector {...props} />
  </Suspense>
);

export { LivenessView };
