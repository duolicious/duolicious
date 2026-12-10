import { registerRootComponent } from 'expo';
import { loadFonts } from './app-startup/fonts';
import { LIVENESS_PATH } from './verification/liveness-path';

const root = document.getElementById('root');

if (window.location.pathname === `/${LIVENESS_PATH}` && root) {
  loadFonts();
  import('./verification/liveness-page')
    .then(({ mountLivenessPage }) => mountLivenessPage(root));
} else {
  registerRootComponent(require('./App').default);
}
