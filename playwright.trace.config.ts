import { defineConfig, devices } from "@playwright/test";

// Trace UX journeys (e2e/trace): the preview screens on demo data, no database.
//   npm run test:e2e:trace
// Runs its own dev server on :5182 with Trace on and fixture data, in its own
// build folder so it can sit beside `npm run dev`. PW_CHROMIUM_PATH points at a
// preinstalled Chromium when Playwright's own download isn't there (cloud
// sessions: /opt/pw-browsers/chromium).
const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "e2e/trace",
  timeout: 60_000,
  fullyParallel: true,
  reporter: [["list"], ["json", { outputFile: ".trace-eval/playwright.json" }]],
  use: {
    baseURL: "http://localhost:5182",
    trace: "off",
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npx next dev -p 5182",
    url: "http://localhost:5182/trace-preview",
    reuseExistingServer: true,
    timeout: 180_000,
    env: { NEXT_PUBLIC_TRACE_DEV: "1", NEXT_PUBLIC_TRACE_DATA: "fixture", NEXT_DIST_DIR: ".next-trace" },
  },
});
