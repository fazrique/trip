import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { ...devices["Pixel 7"], geolocation: { latitude: 35.6595, longitude: 139.7005 }, permissions: ["geolocation"], locale: "en-MY" },
});
