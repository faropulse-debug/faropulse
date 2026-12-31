import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.E2E_PORT ?? '3000';
const URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: URL,
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // En CI, y con E2E_COMPILADA=1, corre sobre la app ya compilada: hay que hacer el build antes.
  webServer: {
    command: `${process.env.CI || process.env.E2E_COMPILADA ? 'npx next start' : 'npx next dev'} -p ${PORT}`,
    url: `${URL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
