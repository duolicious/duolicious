import { registerRootComponent } from 'expo';
import { lazy, Suspense } from 'react';
import { loadFonts } from './app-startup/fonts';
import { LIVENESS_PATH } from './verification/liveness-path';

const LivenessPage = lazy(() => import('./verification/liveness-page'));

const LivenessRoot = () => (
  <Suspense>
    <LivenessPage />
  </Suspense>
);

if (window.location.pathname === `/${LIVENESS_PATH}`) {
  loadFonts();
  registerRootComponent(LivenessRoot);
} else {
  registerRootComponent(require('./App').default);
}
