import { registerRootComponent } from 'expo';
import { lazy, Suspense } from 'react';
import { loadFonts } from './app-startup/fonts';

const LivenessPage = lazy(() => import('./verification/liveness-page'));

const LivenessRoot = () => (
  <Suspense>
    <LivenessPage />
  </Suspense>
);

if (window.location.pathname === '/liveness') {
  loadFonts();
  registerRootComponent(LivenessRoot);
} else {
  registerRootComponent(require('./App').default);
}
