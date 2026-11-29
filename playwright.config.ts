import { defineConfig } from "@playwright/test";

const connection = new URL(
  process.env.MASAREEF_TEST_DATABASE_URL ?? "http://missing.invalid",
);
if (
  !["127.0.0.1", "localhost", "[::1]"].includes(connection.hostname) ||
  !/^\/masareef_(e2e|test)(_|$)/.test(connection.pathname)
) {
  throw new Error(
    "Set MASAREEF_TEST_DATABASE_URL to a disposable loopback PostgreSQL database named masareef_e2e or masareef_test.",
  );
}
const port = Number(process.env.MASAREEF_TEST_PORT ?? 3382);
const baseURL = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  outputDir: ".next/browser-tests",
  use: {
    baseURL,
    headless: true,
    locale: "en-GB",
    timezoneId: "Africa/Cairo",
    launchOptions: {
      executablePath: process.env.MASAREEF_TEST_BROWSER || undefined,
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port " + port,
    url: baseURL + "/auth/signin",
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      DATABASE_URL: connection.toString(),
      DIRECT_URL: connection.toString(),
      NEXTAUTH_URL: baseURL,
      NEXTAUTH_SECRET: "local-only-disposable-browser-test-secret-45",
      MASAREEF_KEYS_SECRET: "local-only-disposable-provider-test-secret-46",
      ALLOW_DEV_SIGNIN: "0",
      NEXT_TELEMETRY_DISABLED: "1",
      EMAIL_SERVER_HOST: "127.0.0.1",
      EMAIL_SERVER_PORT: "3383",
      EMAIL_SERVER_USER: "qa",
      EMAIL_SERVER_PASSWORD: "qa",
      EMAIL_FROM: "Masareef QA <ledger@example.test>",
    },
  },
});
