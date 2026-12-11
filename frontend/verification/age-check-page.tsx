import { AppRegistry } from 'react-native';
import { KidAgeCheck } from './kid-age-check';
import { AgeCheckViewProps } from './age-check-session';

const mountAgeCheck = (root: HTMLElement, props: AgeCheckViewProps) => {
  root.style.display = 'flex';
  root.style.minHeight = '100vh';
  AppRegistry.registerComponent('age-check', () => KidAgeCheck);
  AppRegistry.runApplication('age-check', { rootTag: root, initialProps: props });
};

export { mountAgeCheck };
