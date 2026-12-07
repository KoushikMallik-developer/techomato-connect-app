import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:4173",
    browserName: "chromium",
    permissions: ["microphone", "camera"],
    // A fake camera and microphone; screen sharing picks the whole screen without asking.
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--auto-select-desktop-capture-source=Entire screen", "--auto-accept-this-tab-capture"] },
  },
  webServer: { command: "bash e2e/start.sh", url: "http://localhost:4173", timeout: 240_000, reuseExistingServer: false },
});
