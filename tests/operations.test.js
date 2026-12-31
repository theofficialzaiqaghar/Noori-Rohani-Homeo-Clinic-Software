import { test } from "node:test";
import assert from "node:assert/strict";
import { seed } from "./pg.js";
test("Clinic writes and denials through PostgreSQL authenticated role", async (t) => {
  const { db, act: a, sessions } = await seed();
  t.after(() => db.close());
  const doctor = sessions[1].user_id,
    day = "2026-01-01";
  const data = {
    name: "Synthetic Record",
    mobile: "03000000000",
    age: 37,
    gender: "Other",
  };
  const read = (u = 1, b) => a(u, "read", {}, b);
  await assert.rejects(a(1, "read", {}, "surjani", "aal1"));
  await assert.rejects(read(5));
  await assert.rejects(a(4, "patient", data));
  const patient = (await a(3, "patient", data)).id;
  await assert.rejects(a(3, "patient", data));
  await a(3, "patient", { ...data, id: patient, city: "Test", version: 1 });
  await assert.rejects(a(3, "patient", { ...data, id: patient, version: 1 }));
  assert.equal((await read(1, "liaquatabad")).patients, null);
  let check = { patient, seen: day + "T10:00", complaint: "Synthetic" };
  await assert.rejects(a(1, "visit", check));
  await assert.rejects(a(5, "visit", check, "liaquatabad"));
  const visit = (await a(2, "visit", check)).id;
  await a(2, "visit", {
    ...check,
    id: visit,
    version: 1,
    observations: "Updated",
  });
  assert.equal((await read(2)).versions.length, 1);
  const rx = {
    patient,
    visit,
    day,
    medicines: [
      {
        name: "Synthetic",
        type: "Test",
        dosage: "Test",
        frequency: "Test",
        duration: "Test",
        instructions: "Test",
      },
    ],
  };
  await a(2, "prescription", rx);
  await assert.rejects(a(2, "prescription", { ...rx, medicines: [{}] }));
  assert.equal((await read(3)).prescriptions, null);
  await a(4, "preference", { kind: "Category", name: "Testing" });
  let expense = {
    category: "Testing",
    description: "Test",
    day,
    method: "Cash",
    amount: 50,
  };
  let exp = await a(4, "expense", expense);
  await assert.rejects(a(4, "expense", { ...expense, receipt: "YWJj" }));
  await a(4, "voidExpense", { ...exp, reference: "wrong amount" });
  assert.equal((await read(4)).expenses.length, 2);
  await assert.rejects(a(3, "expense", expense));
  let item = await a(4, "item", {
    name: "Test",
    category: "Test",
    brand: "Test",
    supplier: "Test",
    unit: "pack",
    batch: "X",
    purchase: 2,
    sale: 3,
    expiry: "2099-01-01",
    minimum: 5,
  });
  await a(4, "stock", {
    ...item,
    quantity: 10,
    kind: "Purchase",
    reason: "restock",
  });
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      a(4, "stock", { ...item, quantity: 7, kind: "Usage", reason: "test" }),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await read(4)).inventory[0].quantity, 3);
  const snapshot = await read();
  assert.equal(snapshot.account.email, "synthetic1@example.invalid");
  assert.equal(snapshot.attribution[doctor], "Doctor " + doctor.slice(0, 6));
  for (const u of [1, 2, 3, 4]) {
    const result = await read(u);
    for (const key of [
      "appointments",
      "payments",
      "invoices",
      "people",
      "activity",
      "security",
    ])
      assert.equal(Object.hasOwn(result, key), false);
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
      await assert.rejects(
        a(u, op, {
          id: doctor,
          role: "doctor",
          name: "Test",
          email: "synthetic6@example.invalid",
          phone: "123",
          address: "Example",
          day,
          patient,
        }),
        { code: "42501" },
      );
  }
  assert.equal((await read(2)).visits.length, 1);
  assert.equal((await read(4)).inventory[0].quantity, 3);
  assert.equal(
    (await db.query("select count(*)::int as n from activity_log")).rows[0].n,
    11,
  );
});
test("Fixed branches reject edits, additions, removals and truncation, retired tables absent", async (t) => {
  const { db } = await seed();
  t.after(() => db.close());
  for (const query of [
    "update branches set phone='123'",
    "delete from branches",
    "insert into branches(code,name) values('third','Third')",
    "truncate branches cascade",
  ])
    await assert.rejects(db.exec(query), { code: "42501" });
  assert.deepEqual(
    (
      await db.query("select code from branches where active order by code")
    ).rows.map((b) => b.code),
    ["liaquatabad", "surjani"],
  );
  for (const name of [
    "staff_directory",
    "staff_profiles",
    "staff_branch_roles",
    "appointments",
    "payments",
    "invoices",
  ])
    assert.equal(
      (await db.query("select to_regclass($1) as t", ["public." + name]))
        .rows[0].t,
      null,
    );
});
