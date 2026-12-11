import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "prototype.spec.ts",
  outputDir: "../../../test-results/task-status-prototype",
  projects: [
    {
      name: "desktop-chromium",
      use: { browserName: "chromium", viewport: { width: 1440, height: 900 } },
    },
  ],
});
