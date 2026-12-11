import { Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import { useAppTheme, useAppThemeLoader } from './app-theme';

let mockHasGold = true;
let mockColorScheme = 'light';

jest.mock('../kv-storage/app-theme', () => ({
  appThemePreference: jest.fn(async () => 'system'),
}));

jest.mock('../events/signed-in-user', () => ({
  useSignedInUser: () => [{ hasGold: mockHasGold }],
}));

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockColorScheme,
}));

const App = () => {
  useAppThemeLoader();
  return <Text>{useAppTheme().appThemeName}</Text>;
};

test.each([
  [true, 'dark', 'dark'],
  [true, 'light', 'light'],
  [false, 'dark', 'light'],
])('with Gold %s and a %s device, "Same as device" shows %s', async (
  hasGold, colorScheme, expected,
) => {
  mockHasGold = hasGold;
  mockColorScheme = colorScheme;

  let renderer!: ReturnType<typeof create>;
  await act(async () => {
    renderer = create(<App />);
  });

  expect(renderer.root.findByType(Text).props.children).toBe(expected);
  act(() => renderer.unmount());
});
