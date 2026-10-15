"use strict";

const { test: base, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const fs = require("node:fs/promises");

async function saveJson(testInfo, name, value) {
  const file = testInfo.outputPath(name);
  await fs.writeFile(file, JSON.stringify(value, null, 2));
  return file;
}

// Install listeners before navigation, and check every test, including interactions.
const test = base.extend({
  browserHealth: [async ({ page, baseURL }, use, testInfo) => {
    const health = { pageErrors: [], consoleErrors: [], failedRequests: [], httpErrors: [], responses: [] };
    const origin = new URL(baseURL).origin;
    const onPageError = (error) => health.pageErrors.push(error.stack || error.message);
    const onConsole = (message) => {
      if (message.type() === "error") {
        health.consoleErrors.push({ text: message.text(), location: message.location() });
      }
    };
    const onRequestFailed = (request) => {
      if (new URL(request.url()).origin === origin) {
        health.failedRequests.push({ url: request.url(), type: request.resourceType(), error: request.failure() });
      }
    };
    const onResponse = (response) => {
      if (new URL(response.url()).origin !== origin) return;
      const entry = { url: response.url(), status: response.status(), type: response.request().resourceType() };
      health.responses.push(entry);
      if (response.status() >= 400) health.httpErrors.push(entry);
    };
    page.on("pageerror", onPageError);
    page.on("console", onConsole);
    page.on("requestfailed", onRequestFailed);
    page.on("response", onResponse);

    await use(health);

    await saveJson(testInfo, "browser-health.json", health);
    expect.soft(health.pageErrors, "Unhandled JavaScript errors").toEqual([]);
    expect.soft(health.consoleErrors, "Browser console.error messages").toEqual([]);
    expect.soft(health.failedRequests, "Failed same-origin requests").toEqual([]);
    expect.soft(health.httpErrors, "Same-origin HTTP errors").toEqual([]);
    page.off("pageerror", onPageError);
    page.off("console", onConsole);
    page.off("requestfailed", onRequestFailed);
    page.off("response", onResponse);
  }, { auto: true }],
});

function controls(page) {
  return {
    button: page.getByRole("button", { name: "点击加一", exact: true }),
    count: page.getByRole("status", { name: "当前点击次数", exact: true }),
    home: page.getByRole("link", { name: "小小实验室首页", exact: true }),
  };
}

async function openPage(page) {
  const response = await page.goto("/", { waitUntil: "load" });
  expect(response, "Navigation must receive an HTTP response").not.toBeNull();
  expect(response.status()).toBe(200);
  await expect(controls(page).count).toHaveText("0");
  // eslint-disable-next-line no-undef -- Playwright executes this callback in the browser document.
  await page.evaluate(() => document.fonts.ready);
  return response;
}

async function expectNoHorizontalOverflow(page) {
  const dimensions = await page.evaluate(() => ({
    // eslint-disable-next-line no-undef -- This callback reads the browser document, not Node.js globals.
    viewport: document.documentElement.clientWidth,
    // eslint-disable-next-line no-undef -- This callback reads the browser document, not Node.js globals.
    document: document.documentElement.scrollWidth,
    // eslint-disable-next-line no-undef -- This callback reads the browser document, not Node.js globals.
    body: document.body.scrollWidth,
  }));
  expect(dimensions.document, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
  expect(dimensions.body, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
  return dimensions;
}

test("page responds successfully and shows the main content", async ({ page, baseURL }) => {
  await openPage(page);
  await expect(page).toHaveURL(`${baseURL}/`);
  await expect(page).toHaveTitle("小小实验室 · 本机网页验收");
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("从一个小页面，开始验证大想法。");
  await expect(page.getByRole("heading", { name: "大小屏，都自在", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "点一下，有回应", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "轻量，也完整", exact: true })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "让数字动起来", exact: true })).toBeVisible();
});

test("viewport has no horizontal overflow and controls remain usable", async ({ page }, testInfo) => {
  await openPage(page);
  const { button, count, home } = controls(page);
  const before = await expectNoHorizontalOverflow(page);
  await expect(home).toBeVisible();
  await expect(home).toBeInViewport();
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  const viewport = page.viewportSize();
  const prefix = `${testInfo.project.name}-${viewport.width}x${viewport.height}`;
  // Acceptance evidence only: no visual baseline or pixel-regression claim.
  await page.screenshot({ path: testInfo.outputPath(`${prefix}-viewport.png`) });
  await page.screenshot({ path: testInfo.outputPath(`${prefix}-fullpage.png`), fullPage: true });
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeInViewport({ ratio: 1 });
  const box = await button.boundingBox();
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.height).toBeGreaterThanOrEqual(48);
  await button.click();
  await expect(count).toHaveText("1");
  const after = await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath(`${prefix}-interaction.png`) });
  await home.click();
  await expect(count).toHaveText("0");
  await expect(home).toBeInViewport();
  await saveJson(testInfo, "layout.json", { viewport, before, after, button: box });
  console.log(`[${testInfo.project.name}] Layout evidence: ${testInfo.outputDir}`);
});

test("mouse clicks increment exactly once and reload resets the count", async ({ page }) => {
  await openPage(page);
  const { button, count } = controls(page);
  for (let expected = 1; expected <= 3; expected += 1) {
    await button.click({ button: "left" });
    await expect(count).toHaveText(String(expected));
  }
  await page.reload({ waitUntil: "load" });
  await expect(count).toHaveText("0");
});

test("Tab reaches the button and Enter and Space increment the count", async ({ page }, testInfo) => {
  await openPage(page);
  const { button, count, home } = controls(page);
  // Use real Tab traversal; locator.focus()/click() would bypass keyboard reachability.
  await page.keyboard.press("Tab");
  await expect(home).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await button.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  const outline = await button.evaluate((element) => {
    // eslint-disable-next-line no-undef -- Locator.evaluate executes inside the browser window.
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("1");
  await page.keyboard.press("Space");
  await expect(count).toHaveText("2");
  await expect(button).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("keyboard-focus.png") });
  await saveJson(testInfo, "keyboard.json", { tabOrder: ["小小实验室首页", "点击加一"], outline, count: 2 });
});

test("scripts and styles load successfully with no runtime errors", async ({ page, browserHealth, baseURL }) => {
  await openPage(page);
  expect(browserHealth.responses).toEqual(expect.arrayContaining([
    expect.objectContaining({ url: `${baseURL}/`, status: 200, type: "document" }),
    expect.objectContaining({ url: `${baseURL}/app.js`, status: 200, type: "script" }),
    expect.objectContaining({ url: `${baseURL}/styles.css`, status: 200, type: "stylesheet" }),
  ]));
  // Prove the loaded script executes and the stylesheet actually applies.
  const { button, count } = controls(page);
  await button.click();
  await expect(count).toHaveText("1");
  await expect(button).toHaveCSS("display", "flex");
  await expect(page.getByRole("main")).toBeVisible();
});

test("axe reports no violations on the full page before and after interaction", async ({ page }, testInfo) => {
  await openPage(page);
  const summaries = [];
  for (const state of ["initial", "after-click"]) {
    if (state === "after-click") {
      await controls(page).button.click();
      await expect(controls(page).count).toHaveText("1");
    }
    // Full document, all default axe rules: no exclusions, tag filters, or disabled rules.
    const results = await new AxeBuilder({ page }).analyze();
    const resultsPath = await saveJson(testInfo, `axe-${state}.json`, results);
    const summary = {
      state, viewport: page.viewportSize(), scope: "Full document; default axe rules; no exclusions",
      engine: results.testEngine, violations: results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) })),
      incomplete: results.incomplete.map(({ id, help, nodes }) => ({ id, help, nodes: nodes.map(({ target, failureSummary, any, all, none }) => ({ target, failureSummary, checks: [...any, ...all, ...none] })) })),
      passes: results.passes.length, inapplicable: results.inapplicable.length, resultsPath,
    };
    summaries.push(summary);
    console.log(`[${testInfo.project.name}/${state}] axe: ${results.violations.length} violations, ${results.incomplete.length} incomplete rules; ${resultsPath}`);
    // Soft assertions ensure both states are scanned even when the first state fails.
    expect.soft(results.violations, `${state}: full-page axe violations`).toEqual([]);
  }
  await saveJson(testInfo, "axe-summary.json", summaries);
});
