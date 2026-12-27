import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  snapshotPathTemplate: '{testDir}/screenshots/{arg}{ext}',
  outputDir: '../maestro-output/test-results',
  reporter: [
    ['html', { open: 'never', outputFolder: '../maestro-output/report' }],
    ['list'],
  ],
  expect: {
    toMatchSnapshot: {
      maxDiffPixels: 25,
    },
  },
  projects: [
    { name: 'clock', testMatch: 'emulator-clock.setup.ts' },
    { name: 'screenshots', testMatch: 'compare-screenshots.ts' },
    { name: 'gesture-chat', testMatch: 'gesture-chat.setup.ts' },
  ],
});
