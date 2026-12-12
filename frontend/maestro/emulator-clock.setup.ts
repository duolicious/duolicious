import { test as setup } from '@playwright/test';
import { execFileSync } from 'child_process';
import {
  SIGNED_IN_CLOCK_OFFSET_MS,
  readSeed,
  steadyTimeZone,
} from '../playwright-tests/backend';

const alarm = (...command: string[]) =>
  execFileSync('adb', ['shell', 'cmd', 'alarm', ...command]);

setup('set the emulator’s clock', () => {
  const seed = readSeed();

  alarm('set-timezone', steadyTimeZone(seed));
  alarm('set-time', String(seed.time + SIGNED_IN_CLOCK_OFFSET_MS));
});
