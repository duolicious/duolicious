import { registerRootComponent } from 'expo';
import App from './App';
import { SCREENSHOT_MODE } from './env/env';
import { steadyRandom } from './screenshot-mode/steady-random';

if (SCREENSHOT_MODE) {
  Math.random = steadyRandom();
}

registerRootComponent(App);
