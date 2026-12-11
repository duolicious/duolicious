import fs from 'fs';
import path from 'path';
import { PathConfigMap } from '@react-navigation/native';
import {
  IGNORED_DEEP_LINK_PATHS,
  LEGACY_ROOT_PATHS,
  PROFILE_SUBROUTES,
  createLinking,
} from './linking';
import { LIVENESS_PATH } from '../verification/liveness-path';

jest.mock('../events/signed-in-user', () => ({
  getSignedInUser: () => undefined,
  isWebLoggedOut: () => false,
}));

const SLUG_REGEX = /^[a-z0-9_-]+$/;

const reservedSlugs = (): Set<string> => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../backend/service/api/person/urlslug/__init__.py'),
    'utf8',
  );
  const block = source.match(/^RESERVED_SLUGS = \{\n([\s\S]*?)^\}/m)?.[1] ?? '';
  const code = block.replace(/#.*$/gm, '');
  return new Set([...code.matchAll(/'([^']+)'/g)].map((m) => m[1]));
};

const routePaths = (screens: PathConfigMap<object>, prefix: string): string[] =>
  Object.values(screens).flatMap((screen) => {
    if (typeof screen === 'string') return [`${prefix}/${screen}`];
    if (!screen) return [];
    const nested = `${prefix}/${screen.path ?? ''}`;
    return screen.screens ? routePaths(screen.screens, nested) : [nested];
  });

const routeSegments = (): string[] => {
  const screens = createLinking().config?.screens ?? {};
  return routePaths(screens, '').map((p) => p.split('/').find(Boolean) ?? '');
};

const publicDirectories = (): string[] =>
  fs.readdirSync(path.join(__dirname, '../public'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

test('every top-level web path is a reserved profile slug', () => {
  const paths = [
    ...routeSegments(),
    ...publicDirectories(),
    ...PROFILE_SUBROUTES,
    ...LEGACY_ROOT_PATHS,
    ...IGNORED_DEEP_LINK_PATHS,
    LIVENESS_PATH,
  ].filter((segment) => SLUG_REGEX.test(segment));

  const reserved = reservedSlugs();

  expect(reserved.size).toBeGreaterThan(0);
  expect(paths.filter((segment) => !reserved.has(segment))).toEqual([]);
});
