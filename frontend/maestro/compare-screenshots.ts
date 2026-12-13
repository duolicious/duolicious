import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'fs';
import { basename, dirname, join } from 'path';
import { PNG } from 'pngjs';

const OUTPUT = 'maestro-output';
const BASELINES = 'maestro/screenshots';
const MAGENTA = Buffer.from([255, 0, 255, 255]);
const CHANGING_SYSTEM_UI = {
  statusBarIconsExceptBattery: { x: 0, y: 40, width: 976, height: 61 },
  navigationHandle: { x: 390, y: 2356, width: 301, height: 25 },
};

const withChangingSystemUiBlanked = (path: string) => {
  const screenshot = PNG.sync.read(readFileSync(path));
  for (const { x, y, width, height } of Object.values(CHANGING_SYSTEM_UI)) {
    for (let row = y; row < y + height; row++) {
      const start = (row * screenshot.width + x) * 4;
      screenshot.data.fill(MAGENTA, start, start + width * 4);
    }
  }
  return PNG.sync.write(screenshot);
};

const taken = new Map(
  readdirSync(OUTPUT, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.png') && basename(dirname(path)) === 'takeScreenshot')
    .map((path) => [basename(path), join(OUTPUT, path)]),
);

for (const [name, path] of taken) {
  test(name, () => {
    expect(withChangingSystemUiBlanked(path)).toMatchSnapshot(name);
  });
}

test(`every screenshot in ${BASELINES} was taken`, () => {
  expect(readdirSync(BASELINES).filter((name) => !taken.has(name))).toEqual([]);
});
