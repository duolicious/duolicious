import { ReactNode, useLayoutEffect } from 'react';
import { Appearance, StatusBar, Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import { notify } from '../events/events';
import {
  AppThemeName,
  AppThemePreference,
  useAppTheme,
  useAppThemeLoader,
} from './app-theme';

let mockHasGold = true;

jest.mock('../kv-storage/app-theme', () => ({
  appThemePreference: jest.fn(() => new Promise(() => {})),
}));

jest.mock('../events/signed-in-user', () => ({
  getSignedInUser: () => ({ hasGold: mockHasGold }),
  listenSignedInUser: () => () => {},
  useHasGold: () => mockHasGold,
}));

jest.spyOn(StatusBar, 'setTranslucent').mockImplementation(() => {});
jest.spyOn(StatusBar, 'setBackgroundColor').mockImplementation(() => {});

const ThemeName = () => <Text>{useAppTheme().appThemeName}</Text>;

const ChangesThemeOnMount = () => {
  useLayoutEffect(() => {
    notify<AppThemeName>('updated-theme', 'dark');
  }, []);

  return null;
};

const Loader = () => {
  useAppThemeLoader();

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

test.each([
  ['before', [<ChangesThemeOnMount key="change" />, <ThemeName key="name" />]],
  ['after', [<ThemeName key="name" />, <ChangesThemeOnMount key="change" />]],
])('shows a theme set while mounting, %s its own layout effect', (_, children) => {
  notify<AppThemeName>('updated-theme', 'light');

  expect(render(children)).toBe('dark');
});

test.each([
  [true, 'dark', 'system', 'dark'],
  [true, 'light', 'system', 'light'],
  [true, 'light', 'dark', 'dark'],
  [true, 'dark', 'light', 'light'],
  [false, 'dark', 'system', 'light'],
  [false, 'light', 'dark', 'light'],
] as const)('with Gold %s and a %s device, the %s setting shows %s', (
  hasGold, deviceTheme, preference, expected,
) => {
  mockHasGold = hasGold;
  jest.spyOn(Appearance, 'getColorScheme').mockReturnValue(deviceTheme);
  notify<AppThemePreference>('updated-theme-preference', preference);

  expect(render([<Loader key="loader" />, <ThemeName key="name" />]))
    .toBe(expected);
});

test('follows the device while the setting is "Same as device"', () => {
  mockHasGold = true;
  const getColorScheme = jest.spyOn(Appearance, 'getColorScheme');
  const addChangeListener = jest.spyOn(Appearance, 'addChangeListener');
  getColorScheme.mockReturnValue('light');
  notify<AppThemePreference>('updated-theme-preference', 'system');

  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(<><Loader /><ThemeName /></>);
  });
  const themeName = () => renderer.root.findByType(Text).props.children;
  expect(themeName()).toBe('light');

  getColorScheme.mockReturnValue('dark');
  act(() => addChangeListener.mock.calls[0][0]({ colorScheme: 'dark' }));
  expect(themeName()).toBe('dark');

  act(() => notify<AppThemePreference>('updated-theme-preference', 'light'));
  expect(themeName()).toBe('light');

  act(() => renderer.unmount());
});
