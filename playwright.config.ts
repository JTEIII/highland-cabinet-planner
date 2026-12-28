import { defineConfig } from '@playwright/test'

const previewHost = '127.0.0.1'
const previewPort = 4173
const previewOrigin = `http://${previewHost}:${previewPort}`
const appBase = '/highland-cabinet-planner/'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    actionTimeout: 10_000,
    baseURL: `${previewOrigin}${appBase}`,
    browserName: 'chromium',
    headless: true,
    launchOptions: {
      args: ['--disable-lcd-text', '--font-render-hinting=none'],
    },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'phone',
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --host ${previewHost} --port ${previewPort} --strictPort`,
    url: `${previewOrigin}${appBase}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
