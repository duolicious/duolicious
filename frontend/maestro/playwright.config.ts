import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'compare-screenshots.ts',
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
});
