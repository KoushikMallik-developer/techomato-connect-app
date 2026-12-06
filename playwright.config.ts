import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  use: { baseURL: "http://localhost:4173", browserName: "chromium" },
  webServer: { command: "bash e2e/start.sh", url: "http://localhost:4173", timeout: 240_000, reuseExistingServer: false },
});
