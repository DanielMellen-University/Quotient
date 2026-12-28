// QT-112 Playwright configuration for the browser smoke suite.
// Serves the production ui.web bundle built by scripts/build-ui-web.sh
// (QUOTIENT_WEB_DIR, default build/ui-check/web) and runs
// tests/e2e/quotient.spec.mjs in headless Chrome.
import { defineConfig } from 'playwright/test'

const webDir = process.env.QUOTIENT_WEB_DIR || 'build/ui-check/web'
const port = Number(process.env.QUOTIENT_E2E_PORT || 4173)

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60000,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    headless: true,
    viewport: { width: 1280, height: 900 },
    launchOptions: {
      executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
      args: ['--no-sandbox', '--disable-gpu-sandbox'],
    },
  },
  webServer: {
    command: 'python3 -m http.server ' + port + ' --bind 127.0.0.1 --directory ' + webDir,
    url: 'http://127.0.0.1:' + port + '/index.html',
    reuseExistingServer: false,
  },
})
