import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fixture } from "./fixture.js";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const active = await fixture(),
  offline = await fixture({ offline: true });
const enrollment = await fixture({
  enrollment: {
    secret: "SYNTHETIC",
    qr: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>',
  },
});
const errors = [];
try {
  await mkdir("test-results", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      !msg.text().includes("Failed to load resource")
    )
      errors.push(msg.text().slice(-180));
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if ([active.origin, offline.origin, enrollment.origin].includes(url.origin))
      return route.continue();
    errors.push("Unexpected request to " + url.origin);
    return route.abort();
  });
  const byText = (text) => page.getByText(text, { exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "test-results/" + name + ".png",
      fullPage: true,
    });
  };
  await page.goto(offline.url + "/");
  await page.getByRole("status").waitFor();
  assert(await button("Sign in").isDisabled());
  assert(await page.locator("#password").isDisabled());
  await shot("setup-pending");
  await page.goto(enrollment.url + "/activate");
  await page.locator("#email").fill("staff@example.invalid");
  await page.locator("#password").fill("test-only");
  await button("Sign in").click();
  await page.getByRole("alert").waitFor();
  assert(await page.locator("#approval").isVisible());
  await page.locator("#approval").fill("abc12345-1111-4111-8111-111111111111");
  await button("Sign in").click();
  await byText("Set up verification").waitFor();
  await page.locator("summary").click();
  await byText("SYNTHETIC").waitFor();
  await button("Back to sign in").click();
  await byText("Welcome back").waitFor();
  await page.goto(active.url);
  await byText("Welcome back").waitFor();
  await page.goto(active.url + "/dashboard");
  await page.waitForURL(active.url);
  await byText("Welcome back").waitFor();
  await shot("login-desktop");
  for (const [width, height] of [
    [1366, 768],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 650],
  ]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (width === 390 || width === 1366 || width === 1024)
      await shot("login-" + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Need help?").click();
  await byText("Sign-in help").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#email").fill("staff@example.invalid");
  await page.locator("#password").fill("test-only");
  await button("Show password").click();
  assert.equal(await page.locator("#password").getAttribute("type"), "text");
  await button("Hide password").click();
  await button("Sign in").click();
  await page.locator("#code").fill("000000");
  await button("Verify and sign in").click();
  await page.getByRole("alert").waitFor();
  await page.locator("#code").fill("012345");
  await button("Verify and sign in").click();
  await page.waitForURL(active.url + "/dashboard");
  await byText("Surjani Town Branch · Owner").waitFor();
  await page.reload();
  await byText("Surjani Town Branch · Owner").waitFor();
  for (const old of [
    "appointments",
    "staff",
    "branches",
    "billing",
    "access",
  ]) {
    await page.goto(active.url + "/" + old);
    await byText("Access denied").waitFor();
    await byText("Back to overview").click();
    await page.locator(".metric").first().waitFor();
  }
  await page.getByLabel("Active branch").selectOption("liaquatabad");
  await byText("Liaquatabad Town Branch · Doctor").waitFor();
  await page.goto(active.url + "/unknown");
  await byText("Access denied").waitFor();
  assert.equal(await page.evaluate(() => document.cookie), "");
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  await button("Menu").click();
  await button("Sign out").click();
  await byText("Welcome back").waitFor();
  await page.goto(active.url + "/dashboard");
  await byText("Welcome back").waitFor();
  active.state.direct = true;
  active.state.memberships = [
    { branch: "surjani", role: "owner" },
    { branch: "liaquatabad", role: "owner" },
  ];
  assert.equal(await page.locator("#approval").count(), 0);
  await page.locator("#email").fill("staff@example.invalid");
  await page.locator("#password").fill("test-only");
  await button("Sign in").click();
  await page.waitForURL(active.url + "/dashboard");
  await page.locator(".metric").first().waitFor();
  assert.equal(await page.locator("#code").count(), 0);
  await page.getByLabel("Active branch").selectOption("liaquatabad");
  await byText("Liaquatabad Town Branch · Owner").waitFor();
  await button("Menu").click();
  await button("Sign out").click();
  await byText("Welcome back").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: offline lock, direct owner login and both branches, 6 screen sizes, help, show/hide, MFA, protected deep links, refresh, role switching, direct denial, storage, logout, no external requests",
  );
} finally {
  active.close();
  offline.close();
  enrollment.close();
  await browser.close();
}
