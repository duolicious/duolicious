import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'fs';
import { basename, dirname, join } from 'path';

const OUTPUT = 'maestro-output';
const BASELINES = 'maestro/screenshots';

const taken = new Map(
  readdirSync(OUTPUT, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.png') && basename(dirname(path)) === 'takeScreenshot')
    .map((path) => [basename(path), join(OUTPUT, path)]),
);

for (const [name, path] of taken) {
  test(name, () => {
    expect(readFileSync(path)).toMatchSnapshot(name);
  });
}

test(`every screenshot in ${BASELINES} was taken`, () => {
  expect(readdirSync(BASELINES).filter((name) => !taken.has(name))).toEqual([]);
});
