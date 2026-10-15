"use strict";

const fs = require("node:fs/promises");
const { openSync, closeSync } = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { acquireLock, qualityDirectory } = require("./validation-lock.cjs");

const root = path.resolve(__dirname, "..");
const host = "127.0.0.1";
const categories = ["performance", "seo", "best-practices"];
const abort = new AbortController();
const children = [];
const summary = { status: "running", candidates: [], attempts: [], processes: [] };
const runDirectory = path.join(qualityDirectory, `audit-${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => abort.abort(new Error(`Audit interrupted by ${signal}`)));
}

async function saveJson(file, value) {
  await fs.writeFile(file, JSON.stringify(value, null, 2));
}

async function choosePort(preferred = 0) {
  try {
    return await new Promise((resolve, reject) => {
      const probe = net.createServer();
      probe.once("error", reject);
      probe.listen({ host, port: preferred, exclusive: true }, () => {
        const port = probe.address().port;
        probe.close((error) => error ? reject(error) : resolve(port));
      });
    });
  } catch (error) {
    if (preferred && error.code === "EADDRINUSE") return choosePort();
    throw error;
  }
}

function startProcess(label, executable, args, logPath, env = process.env) {
  const log = openSync(logPath, "a");
  let child;
  try {
    child = spawn(executable, args, {
      cwd: root, env, windowsHide: true, detached: process.platform !== "win32",
      stdio: ["ignore", log, log],
    });
  } finally {
    closeSync(log);
  }
  const record = { label, child, pid: child.pid, logPath, closed: false, error: null };
  child.once("error", (error) => { record.error = error.message; });
  record.done = new Promise((resolve) => {
    child.once("close", (code, signal) => {
      Object.assign(record, { closed: true, exitCode: code, signal });
      resolve();
    });
  });
  children.push(record);
  return record;
}

function assertRunning(record) {
  if (record.error || record.closed) {
    throw new Error(`${record.label}: ${record.error || `exited with ${record.exitCode}`}; log: ${record.logPath}`);
  }
}

async function waitFor(predicate, timeout, label, record) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    abort.signal.throwIfAborted();
    if (record) assertRunning(record);
    try {
      const result = await predicate();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ""}`);
}

function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

async function stopProcess(record) {
  if (!record || record.closed || !record.pid) return;
  // Kill only the tree of a child created above, never processes found by name/port.
  if (process.platform === "win32") {
    const result = spawnSync("taskkill.exe", ["/PID", String(record.pid), "/T", "/F"], { windowsHide: true, encoding: "utf8" });
    record.cleanupCommandExitCode = result.status;
    if (result.error) throw result.error;
  } else {
    try { process.kill(-record.pid, "SIGTERM"); } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  await Promise.race([record.done, delay(5_000)]);
  if (pidAlive(record.pid)) throw new Error(`Could not stop owned ${record.label} PID ${record.pid}`);
}

async function browserCandidates() {
  // Read the installed Playwright metadata; the Shell is a different executable from full Chromium.
  const coreRoot = path.dirname(require.resolve("playwright-core/package.json"));
  const metadata = JSON.parse(await fs.readFile(path.join(coreRoot, "browsers.json"), "utf8"));
  const shell = metadata.browsers.find((entry) => entry.name === "chromium-headless-shell");
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH === "0" ? path.join(coreRoot, ".local-browsers")
    : process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "ms-playwright");
  const paths = [
    path.join(cache, `chromium_headless_shell-${shell.revision}`, "chrome-headless-shell-win64", "chrome-headless-shell.exe"),
    path.join(process.env.PROGRAMFILES || "C:/Program Files", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "C:/Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] || "C:/Program Files (x86)", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.PROGRAMFILES || "C:/Program Files", "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  const available = [];
  for (const executable of new Set(paths)) {
    try { if ((await fs.stat(executable)).isFile()) available.push(executable); } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return available;
}

function validateReport(report, url, mode) {
  if (!report || report.runtimeError) throw new Error(`Lighthouse runtime error: ${JSON.stringify(report?.runtimeError)}`);
  if (report.requestedUrl !== url) throw new Error(`Unexpected requested URL: ${report.requestedUrl}`);
  const finalUrls = [report.finalDisplayedUrl, report.finalAuditedUrl, report.finalUrl].filter(Boolean);
  if (!finalUrls.length || finalUrls.some((value) => new URL(value).href !== url)) {
    throw new Error(`Unexpected final URL(s): ${JSON.stringify(finalUrls)}`);
  }
  if (!Array.isArray(report.runWarnings)) throw new Error("Report has no runWarnings array");
  if (report.configSettings?.formFactor !== mode) throw new Error(`Unexpected form factor: ${report.configSettings?.formFactor}`);
  const scores = {};
  for (const category of categories) {
    const value = report.categories?.[category];
    if (!Number.isFinite(value?.score) || value.score < 0 || value.score > 1 || !value.auditRefs?.length) {
      throw new Error(`Missing/invalid ${category} category; refusing to accept an empty report`);
    }
    scores[category] = Math.round(value.score * 100);
  }
  const metrics = {};
  for (const id of ["largest-contentful-paint", "cumulative-layout-shift", "total-blocking-time"]) {
    const value = report.audits?.[id]?.numericValue;
    if (!Number.isFinite(value) || value < 0) throw new Error(`Missing/invalid metric ${id}`);
    metrics[id] = value;
  }
  const auditErrors = Object.values(report.audits).filter((audit) => audit.scoreDisplayMode === "error");
  if (auditErrors.length) throw new Error(`Individual audits failed: ${JSON.stringify(auditErrors.map(({ id, errorMessage }) => ({ id, errorMessage })))}`);
  const findings = Object.values(report.audits)
    .filter((audit) => typeof audit.score === "number" && audit.score < 1 && !["informative", "manual", "notApplicable"].includes(audit.scoreDisplayMode))
    .map(({ id, title, score, displayValue, description }) => ({ id, title, score, displayValue, description }));
  return { mode, scores, metrics, findings, finalUrls, runWarnings: report.runWarnings, lighthouseVersion: report.lighthouseVersion };
}

async function auditMode(executable, attemptDirectory, mode, url) {
  const directory = path.join(attemptDirectory, mode);
  const profile = path.join(directory, "browser-profile");
  await fs.mkdir(profile, { recursive: true });
  const debugPort = await choosePort();
  const childEnv = { ...process.env, CHROME_PATH: executable };
  const browser = startProcess(`${mode} browser`, executable, [
    "--headless", `--remote-debugging-address=${host}`, `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "about:blank",
  ], path.join(directory, "browser.log"), childEnv);
  browser.debugPort = debugPort;
  let cli;
  try {
    const version = await waitFor(async () => {
      const response = await fetch(`http://${host}:${debugPort}/json/version`, { signal: AbortSignal.timeout(1_000) });
      return response.ok && response.json();
    }, 15_000, "Browser debugging endpoint", browser);
    if (![host, "localhost", "[::1]"].includes(new URL(version.webSocketDebuggerUrl).hostname)) {
      throw new Error("Browser debugging endpoint is not loopback");
    }
    const reportPath = path.join(directory, "lighthouse.json");
    const cliPath = path.join(path.dirname(require.resolve("lighthouse/package.json")), "cli", "index.js");
    const args = [cliPath, url, `--port=${debugPort}`, `--hostname=${host}`,
      "--only-categories=performance,seo,best-practices", "--output=json", `--output-path=${reportPath}`,
      "--no-enable-error-reporting", "--quiet"];
    if (mode === "desktop") args.push("--preset=desktop");
    await saveJson(path.join(directory, "invocation.json"), { executable, chromePath: childEnv.CHROME_PATH, debugPort, profile, command: process.execPath, args });
    console.log(`Auditing ${mode}: ${url} with ${version.Browser}`);
    cli = startProcess(`${mode} Lighthouse CLI`, process.execPath, args, path.join(directory, "lighthouse.log"), childEnv);
    await waitFor(() => cli.closed, 180_000, "Lighthouse CLI");
    if (cli.error || cli.exitCode !== 0) throw new Error(`Lighthouse CLI failed: ${cli.error || `exit ${cli.exitCode}`}; log: ${cli.logPath}`);
    const report = JSON.parse(await fs.readFile(reportPath, "utf8"));
    const result = { ...validateReport(report, url, mode), reportPath, browser: version.Browser, cliExitCode: cli.exitCode };
    console.log(JSON.stringify(result, null, 2));
    return result;
  } finally {
    try { await stopProcess(cli); } finally { await stopProcess(browser); }
  }
}

async function main() {
  await fs.mkdir(runDirectory, { recursive: true });
  console.log(`Audit output: ${runDirectory}`);
  let release;
  try {
    release = await acquireLock("lighthouse");
    const port = await choosePort(4175);
    const baseURL = `http://${host}:${port}`;
    summary.url = `${baseURL}/`;
    summary.serverPort = port;
    const server = startProcess("audit server", process.execPath, ["server.cjs"], path.join(runDirectory, "server.log"), { ...process.env, PORT: String(port) });
    summary.serverPid = server.pid;
    await waitFor(async () => {
      const log = await fs.readFile(server.logPath, "utf8");
      if (!log.includes(`Local: ${baseURL}`)) return false;
      return (await fetch(summary.url, { signal: AbortSignal.timeout(1_000) })).status === 200;
    }, 10_000, "Owned audit server", server);
    summary.candidates = await browserCandidates();
    if (!summary.candidates.length) throw new Error("No installed Chrome, Edge, or matching Chromium Headless Shell found");
    for (const [index, executable] of summary.candidates.entries()) {
      abort.signal.throwIfAborted();
      const attempt = { executable, results: [] };
      summary.attempts.push(attempt);
      try {
        const directory = path.join(runDirectory, `browser-${index + 1}`);
        // Each mode finishes and its browser exits before starting the next mode.
        for (const mode of ["mobile", "desktop"]) {
          attempt.results.push(await auditMode(executable, directory, mode, summary.url));
        }
        summary.selectedBrowser = executable;
        summary.status = attempt.results.some((result) => result.runWarnings.length) ? "completed-with-warnings" : "completed";
        break;
      } catch (error) {
        attempt.error = error.message;
        console.error(`Browser attempt failed: ${error.message}`);
      }
    }
    if (!summary.selectedBrowser) throw new Error("No installed browser completed both audits; see attempt logs");
  } catch (error) {
    summary.status = "failed";
    summary.error = error.message;
    process.exitCode = 1;
    console.error(error.message);
  } finally {
    const cleanupErrors = [];
    for (const record of [...children].reverse()) {
      try { await stopProcess(record); } catch (error) { cleanupErrors.push(error.message); }
      summary.processes.push({ label: record.label, pid: record.pid, exitCode: record.exitCode, error: record.error,
        alive: pidAlive(record.pid), debugPort: record.debugPort, logPath: record.logPath });
    }
    try { if (release) await release(); } catch (error) { cleanupErrors.push(error.message); }
    summary.cleanupErrors = cleanupErrors;
    if (cleanupErrors.length || summary.processes.some((record) => record.alive)) {
      summary.status = "failed";
      process.exitCode = 1;
    }
    await saveJson(path.join(runDirectory, "summary.json"), summary);
    console.log(`Audit ${summary.status}; summary: ${path.join(runDirectory, "summary.json")}`);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
