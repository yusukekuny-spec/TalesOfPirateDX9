import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  workers: 2,
  fullyParallel: true,
  reporter: 'line',
  use: {
    viewport: { width: 1360, height: 860 },
    // Software drawing, so that the tests also run on machines without a graphics card.
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
});
