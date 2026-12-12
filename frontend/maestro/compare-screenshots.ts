import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'fs';
import { basename, dirname, join } from 'path';
import { PNG } from 'pngjs';

const OUTPUT = 'maestro-output';
const BASELINES = 'maestro/screenshots';
const STATUS_BAR_HEIGHT = 136;
const NAVIGATION_HANDLE_HEIGHT = 63;

const withoutSystemBars = (path: string) => {
  const screenshot = PNG.sync.read(readFileSync(path));
  const app = new PNG({
    width: screenshot.width,
    height: screenshot.height - STATUS_BAR_HEIGHT - NAVIGATION_HANDLE_HEIGHT,
  });
  PNG.bitblt(screenshot, app, 0, STATUS_BAR_HEIGHT, app.width, app.height, 0, 0);
  return PNG.sync.write(app);
};

const taken = new Map(
  readdirSync(OUTPUT, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.png') && basename(dirname(path)) === 'takeScreenshot')
    .map((path) => [basename(path), join(OUTPUT, path)]),
);

for (const [name, path] of taken) {
  test(name, () => {
    expect(withoutSystemBars(path)).toMatchSnapshot(name);
  });
}

test(`every screenshot in ${BASELINES} was taken`, () => {
  expect(readdirSync(BASELINES).filter((name) => !taken.has(name))).toEqual([]);
});
