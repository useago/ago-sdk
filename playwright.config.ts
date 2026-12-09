import { defineConfig, devices } from "@playwright/test";

// Real-browser tests on examples/simple-mpa against the scripted mock backend.
// Needs the build: `npm run build && npm run test:e2e`.
const SITE_PORT = 4791;
const MOCK_PORT = 4792;

export default defineConfig({
  testDir: "tests/e2e",
  // One mock backend for every test: run them one at a time.
  workers: 1,
  timeout: 60_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    video: process.env.E2E_VIDEO ? "on" : "off",
  },
  webServer: [
    {
      command: `node examples/simple-mpa/serve.mjs`,
      env: { PORT: String(SITE_PORT) },
      url: `http://127.0.0.1:${SITE_PORT}/examples/simple-mpa/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `node examples/simple-mpa/mock-backend.mjs`,
      // Slow enough that each page of the tour lives a few hundred ms.
      env: { PORT: String(MOCK_PORT), WORD_MS: "40" },
      url: `http://127.0.0.1:${MOCK_PORT}/__mock/state`,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
