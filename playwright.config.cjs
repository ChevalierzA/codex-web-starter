"use strict";

const { defineConfig } = require("@playwright/test");
const { createHash } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");

// Keep the ordinary development service on 4173 untouched.
// If occupied, choose a free port here; baseURL and webServer stay in sync.
const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;
const projectId = createHash("sha256").update(__dirname).digest("hex").slice(0, 8);
// Workers reload this file, so inherit the parent run's ID instead of creating new ones.
const runId = process.env.LOCAL_WEB_ACCEPTANCE_RUN_ID ||= `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`;
// CI supplies a dedicated report root; ordinary local runs keep their temporary paths.
const ciReportDirectory = process.env.CI === "true" && process.env.LOCAL_WEB_CI_REPORT_DIR;
const outputDir = ciReportDirectory
  ? path.join(path.resolve(ciReportDirectory), "test-results")
  : path.join(os.tmpdir(), `local-web-acceptance-${projectId}`, runId);

module.exports = defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.cjs",
  globalSetup: require.resolve("./scripts/validation-lock.cjs"),
  fullyParallel: false,
  workers: 3,
  retries: 0,
  forbidOnly: true,
  timeout: 30_000,
  globalTimeout: ciReportDirectory ? 300_000 : undefined,
  expect: { timeout: 5_000 },
  reporter: ciReportDirectory
    ? [["list"], ["json", { outputFile: path.join(path.resolve(ciReportDirectory), "results.json") }]]
    : "list",
  outputDir,
  preserveOutput: "always",
  use: {
    baseURL,
    browserName: "chromium",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "tablet", use: { viewport: { width: 768, height: 1024 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: "node server.cjs",
    cwd: __dirname,
    env: { PORT: String(port) },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 15_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
