import { ReactNode, useLayoutEffect } from 'react';
import { Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import { notify } from '../events/events';
import { AppThemePreference, useAppTheme } from './app-theme';

let mockHasGold = true;
let mockColorScheme = 'light';

jest.mock('../kv-storage/app-theme', () => ({ appThemePreference: jest.fn() }));

jest.mock('../events/signed-in-user', () => ({
  useHasGold: () => mockHasGold,
}));

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockColorScheme,
}));

const ThemeName = () => <Text>{useAppTheme().appThemeName}</Text>;

const ChangesThemeOnMount = () => {
  useLayoutEffect(() => {
    notify<AppThemePreference>('updated-theme-preference', 'dark');
  }, []);

  return null;
};

const render = (children: ReactNode) => {
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(<>{children}</>);
  });
  const name = renderer.root.findByType(Text).props.children;
  act(() => renderer.unmount());
  return name;
};

beforeEach(() => {
  mockHasGold = true;
  mockColorScheme = 'light';
});

test.each([
  ['before', [<ChangesThemeOnMount key="change" />, <ThemeName key="name" />]],
  ['after', [<ThemeName key="name" />, <ChangesThemeOnMount key="change" />]],
])('shows a theme set while mounting, %s its own layout effect', (_, children) => {
  notify<AppThemePreference>('updated-theme-preference', 'light');

  expect(render(children)).toBe('dark');
});

test.each([
  [true, 'dark', 'dark'],
  [true, 'light', 'light'],
  [false, 'dark', 'light'],
])('with Gold %s and a %s device, "Same as device" shows %s', (
  hasGold, colorScheme, expected,
) => {
  mockHasGold = hasGold;
  mockColorScheme = colorScheme;
  notify<AppThemePreference>('updated-theme-preference', 'system');

  expect(render(<ThemeName />)).toBe(expected);
});
