import { getStateFromPath, getPathFromState } from '@react-navigation/native';
import { createLinking } from './linking';

jest.mock('../events/signed-in-user', () => ({
  getSignedInUser: () => ({ personUuid: 'someone' }),
  isWebLoggedOut: () => false,
}));

test.each([
  'some-user_1',
  '3f2b8c1e-5d4a-4e6f-9a7b-0c1d2e3f4a5b',
])('/in-depth/%s opens the in-depth screen', (handle) => {
  const { config } = createLinking();
  const path = `/in-depth/${handle}`;

  const state = getStateFromPath(path, config);

  expect(state?.routes[0]).toMatchObject({
    name: 'Prospect Profile Screen',
    state: { routes: [{ name: 'In-Depth', params: { personUuid: handle } }] },
  });
  expect(state && getPathFromState(state, config)).toBe(path);
});
