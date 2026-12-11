import { useLayoutEffect } from 'react';
import { Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import { notify } from '../events/events';
import { AppThemeName, useAppTheme } from './app-theme';

jest.mock('../kv-storage/app-theme', () => ({ appThemeName: jest.fn() }));

const ThemeName = () => <Text>{useAppTheme().appThemeName}</Text>;

const ChangesThemeOnMount = () => {
  useLayoutEffect(() => {
    notify<AppThemeName>('updated-theme', 'dark');
  }, []);

  return null;
};

test.each([
  ['before', [<ChangesThemeOnMount key="change" />, <ThemeName key="name" />]],
  ['after', [<ThemeName key="name" />, <ChangesThemeOnMount key="change" />]],
])('shows a theme set while mounting, %s its own layout effect', (_, children) => {
  notify<AppThemeName>('updated-theme', 'light');

  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(<>{children}</>);
  });

  expect(renderer.root.findByType(Text).props.children).toBe('dark');
  act(() => renderer.unmount());
});
