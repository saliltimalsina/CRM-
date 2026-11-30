import { defineConfig, devices } from "@playwright/test";

// Runs against a production build with a throwaway database and the deterministic mock AI.
const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: `rm -rf .e2e-data && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/setup`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { DATA_DIR: ".e2e-data", AI_PROVIDER: "mock", SESSION_SECRET: "e2e-secret-e2e-secret-e2e-secret-123", INSECURE_COOKIES: "1" },
  },
});
