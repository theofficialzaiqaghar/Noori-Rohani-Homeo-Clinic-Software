import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { fixture } from "./fixture.js";
import { seed } from "./pg.js";
const { db, act } = await seed();
let user = 1;
const server = await fixture({
  operation: (branch, action, x) => act(user, action, x, branch),
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
page.setDefaultTimeout(12000);
page.on("dialog", (dialog) => dialog.accept());
const issues = [];
page.on("pageerror", (e) => issues.push(e.name + ": " + e.message));
const by = (t) => page.getByText(t, { exact: true });
const click = async (t) =>
  page.getByRole("button", { name: t, exact: true }).first().click();
const fill = async (x) => {
  for (const [k, v] of Object.entries(x)) {
    let el = page.locator('dialog [name="' + k + '"]');
    if (await el.evaluate((e) => e.tagName === "SELECT"))
      await el.selectOption(v);
    else await el.fill(v);
  }
};
const save = async () => {
  await page
    .locator("dialog button[type=submit],dialog form .bottom button.solid")
    .first()
    .click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await ready();
};
async function ready() {
  await page.locator(".desk").waitFor();
  await page.getByText("Loading clinic records…").waitFor({ state: "hidden" });
  if (await page.locator("[role=alert]").count())
    throw Error(await page.locator("[role=alert]").first().innerText());
}
async function go(name) {
  await page.goto(server.url + "/" + name);
  await ready();
  await page.locator(".panel,.metric").first().waitFor();
}
async function login(i, role) {
  user = i;
  server.state.memberships = [
    { branch: "surjani", role },
    ...(i === 1 ? [{ branch: "liaquatabad", role: "owner" }] : []),
  ];
  await page.goto(server.url + "/");
  await page.locator("#email").fill("staff@example.invalid");
  await page.locator("#password").fill("test-only");
  await click("Sign in");
  await page.locator("#code").fill("012345");
  await click("Verify and sign in");
  await page.locator(".metric").first().waitFor();
}
const logout = async () => {
  await click("Sign out");
  await by("Welcome back").waitFor();
};
async function print() {
  await page.locator("dialog .paper").waitFor();
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ format: "A4" });
  assert(pdf.length > 5000);
  await page.emulateMedia({ media: "screen" });
  await click("Close");
}
try {
  await login(1, "owner");
  await go("patients");
  await click("Register patient");
  await fill({
    name: "Synthetic Person",
    gender: "Other",
    age: "30",
    mobile: "03000000000",
    city: "Test",
  });
  await save();
  await page.getByLabel("Search Patient directory").fill("00000");
  await by("Synthetic Person").waitFor();
  await click("Edit");
  await fill({ city: "Updated" });
  await save();
  await by("Updated").waitFor();
  await page.locator("td").getByRole("button", { name: "Profile" }).click();
  await print();
  let patient = (await act(1, "read")).patients[0].id;
  console.log("PASS patient creation, phone search, edit and profile PDF");
  await logout();
  await login(2, "doctor");
  await go("visits");
  await click("New checkup");
  await fill({ patient, complaint: "Synthetic observation" });
  await save();
  await click("Edit");
  await fill({ observations: "Test revision" });
  await save();
  await click("Prescribe");
  for (const field of await page.locator("fieldset input").all())
    await field.fill("Test");
  await click("Add medicine");
  for (const field of await page
    .locator("fieldset")
    .last()
    .locator("input")
    .all())
    await field.fill("Test two");
  await save();
  await go("prescriptions");
  await click("View & print");
  await print();
  console.log(
    "PASS doctor checkup, edit, multi-item prescription and print media",
  );
  await logout();
  await login(1, "owner");
  await go("expenses");
  await click("Record expense");
  await fill({
    category: "Supplies",
    description: "Test expense",
    method: "Cash",
    amount: "50",
  });
  await page.locator("input[type=file]").setInputFiles("public/noori.png");
  await save();
  await click("Receipt");
  await page.locator("img.receipt").waitFor();
  await click("Close");
  await go("inventory");
  await click("New medicine batch");
  await fill({
    name: "Test",
    brand: "Test",
    supplier: "Synthetic",
    unit: "Unit",
    batch: "Lot",
    category: "Synthetic",
    purchase: "1",
    sale: "2",
    minimum: "4",
    expiry: "2099-08-01",
  });
  await save();
  await click("Move stock");
  await fill({ kind: "Purchase", quantity: "5", reason: "Test purchase" });
  await save();
  await by("5 Unit").waitFor();
  console.log("PASS expense attachment and purchase ledger");
  await go("expenses");
  await click("Reverse");
  await fill({ reference: "Correction" });
  await save();
  await click("Add category or method");
  await fill({ kind: "Method", name: "Test terminal" });
  await save();
  await go("inventory");
  await click("Move stock");
  await fill({ kind: "Usage", quantity: "2", reason: "Test use" });
  await save();
  await by("Low stock").waitFor();
  await go("reports");
  await page.getByLabel("Combine authorized branches").check();
  await page
    .getByRole("cell", { name: "Liaquatabad Town Branch" })
    .first()
    .waitFor();
  let file = page.waitForEvent("download");
  await click("CSV");
  assert.match((await file).suggestedFilename(), /csv$/);
  await click("Last 7 days");
  await page.getByLabel("Group by").selectOption("Month");
  await click("This month");
  await page.getByLabel("Active branch").selectOption("liaquatabad");
  await by("Liaquatabad Town Branch · Owner").waitFor();
  await page.getByLabel("Active branch").selectOption("surjani");
  await by("Surjani Town Branch · Owner").waitFor();
  await go("dashboard");
  await click("Collapse navigation");
  await click("Notifications");
  await click("My account");
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 940 });
    for (const pageName of [
      "dashboard",
      "patients",
      "expenses",
      "inventory",
      "reports",
    ]) {
      await go(pageName);
      assert.equal(
        await page.getByLabel("Active branch").locator("option").count(),
        2,
      );
      assert.doesNotMatch(
        await page.locator(".clinic").innerText(),
        /\b(appointments?|invoice|billing|payment|outstanding|staff|access review|collected|revenue|book appointment|balance due)\b/i,
      );
      assert.equal(
        await page
          .locator(
            'a[href$="/branches"],a[href$="/appointments"],a[href$="/staff"],a[href$="/billing"],a[href$="/access"]',
          )
          .count(),
        0,
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        pageName + " width " + width,
      );
      if (pageName === "dashboard")
        await page.screenshot({
          path: "test-results/workspace-" + width + ".png",
          fullPage: true,
        });
    }
  }
  await click("Menu");
  await click("Sign out");
  await by("Welcome back").waitFor();
  assert.deepEqual(issues, []);
  console.log(
    "PASS fixed branches, combined reports, CSV, responsive layouts, retired pages absent, navigation and logout",
  );
} catch (e) {
  console.error(
    "Screen",
    page.url(),
    issues,
    await page.locator("[role=alert]").allTextContents(),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  await db.close();
}
