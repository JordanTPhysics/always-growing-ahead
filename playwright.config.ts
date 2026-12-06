import { defineConfig } from "@playwright/test";

const databaseName = (process.env.TEST_DB_NAME ?? "AGA_test").trim() || "AGA_test";

if (!/test/i.test(databaseName)) {
  throw new Error(
    `Refusing to start the browser tests against database "${databaseName}".`
  );
}

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  webServer: {
    command: "npx next dev --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/en",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      DB_NAME: databaseName,
      DB_LOCAL: "1",
      NEXT_DIST_DIR: ".next-e2e",
      SMTP_HOST: "",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
    },
  },
});
