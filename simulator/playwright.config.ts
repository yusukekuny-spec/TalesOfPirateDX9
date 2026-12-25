import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:5190',
    viewport: { width: 1360, height: 820 },
    permissions: ['clipboard-read', 'clipboard-write'],
    // Software drawing, so that the tests also run on machines without a graphics card.
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: { command: 'npm run preview -- --port 5190 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:5190', reuseExistingServer: false },
});
