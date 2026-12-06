import { defineConfig, devices } from '@playwright/test';

// When true, the journey runs against an already-running server on baseURL —
// the production Nginx container in the CI container gate — instead of the
// Vite development server.
const externalServer = process.env.PLAYWRIGHT_EXTERNAL_SERVER === 'true';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /research-report-modes\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        channel: process.env.CI ? undefined : 'chrome',
      },
    },
    {
      // The flagged report: a second dev server with the report-modes flag on.
      name: 'report-modes',
      testMatch: /research-report-modes\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        channel: process.env.CI ? undefined : 'chrome',
        baseURL: 'http://localhost:5174',
        // Real scrollbars take width, as they do for users; the fit checks must see them.
        launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
      },
    },
  ],
  webServer: externalServer
    ? undefined
    : [
        {
          command: 'npm run dev',
          url: 'http://localhost:5173',
          reuseExistingServer: !process.env.CI,
          timeout: 120000,
          // The workbench ships dark; its journey needs the flag on the dev server.
          // The report-modes flag stays off here, so the legacy journey sees today's report.
          env: { VITE_RESEARCH_WORKBENCH_ENABLED: 'true', VITE_RESEARCH_REPORT_MODES_ENABLED: 'false' },
        },
        {
          command: 'npm run dev -- --port 5174 --strictPort',
          url: 'http://localhost:5174',
          reuseExistingServer: !process.env.CI,
          timeout: 120000,
          env: { VITE_RESEARCH_WORKBENCH_ENABLED: 'true', VITE_RESEARCH_REPORT_MODES_ENABLED: 'true' },
        },
      ],
});
