import { defineConfig } from '@playwright/test';
import path from 'node:path';

const CHROMIUM_EXE = process.env.PLAYWRIGHT_EXECUTABLE_PATH ||
  path.join(
    process.env.LOCALAPPDATA || '',
    'ms-playwright',
    'chromium-1254',
    'chrome-win64',
    'chrome.exe',
  );

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    headless: true,
    launchOptions: {
      executablePath: CHROMIUM_EXE,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    },
    trace: 'retain-on-failure',
    acceptDownloads: true,
  },
});
