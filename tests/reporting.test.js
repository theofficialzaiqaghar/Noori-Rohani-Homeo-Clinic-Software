import { test } from "node:test";
import assert from "node:assert/strict";
import { stats, normalize } from "../src/model.js";
import { can } from "../permissions.js";
test("Period reports preserve registrations, checkups and expense reversals", () => {
  const d = normalize({
    branch: { code: "surjani" },
    patients: [{ registered: "2026-12-02" }],
    visits: [{ seen: "2026-12-02T13:00:00" }],
    expenses: [
      { day: "2026-12-02", amount: 15.5 },
      { day: "2026-12-03", amount: -15.5 },
    ],
  });
  const month = stats(d, "2026-12-01", "2026-12-31");
  assert.equal(month.spent, 0);
  assert.deepEqual(Object.keys(month).sort(), [
    "branch",
    "expenses",
    "patients",
    "spent",
    "visits",
  ]);
  assert.equal(stats(d, "2026-12-03", "2026-12-03").patients.length, 0);
  assert.equal(stats(d, "2026-12-02", "2026-12-02").visits.length, 1);
  assert.equal(stats(d, "2026-12-02", "2026-12-02").spent, 15.5);
});
test("No role can invoke removed actions", () => {
  for (const role of [
    "doctor",
    "owner",
    "receptionist",
    "accountant",
    "anonymous",
    undefined,
  ]) {
    for (const op of [
      "staff",
      "suspend",
      "restore",
      "revoke",
      "branch",
      "appointment",
      "invoice",
      "payment",
      "reverse",
      "adjust",
    ])
      assert.equal(can(role, op), false);
    assert.equal(can(role, "visit"), role === "doctor");
    assert.equal(can(role, "prescription"), role === "doctor");
    assert.equal(can(role, "__proto__"), false);
    assert.equal(
      can(role, "expense"),
      role === "owner" || role === "accountant",
    );
  }
});
