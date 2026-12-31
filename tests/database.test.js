import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initDb } from "./pg.js";
test("PostgreSQL RLS, enrollment and permissions under real DB roles, synthetic Auth fixtures", async (t) => {
  const db = await initDb();
  t.after(() => db.close());
  const script = readFileSync("supabase/tests/branch_security.sql", "utf8");
  assert.equal(
    script.match(/select pg_temp\.(check_true|denied)\(/g)?.length,
    63,
  );
  assert.match(script.trim(), /rollback;$/i);
  try {
    await db.exec(script);
  } catch (e) {
    throw Error(e.message + " " + (e.where || "") + " " + (e.detail || ""));
  }
  const { rows } = await db.query(
    "select count(*)::int as remaining from auth.users",
  );
  assert.equal(rows[0].remaining, 0);
  t.diagnostic(
    (script.match(/select pg_temp\.(check_true|denied)\(/g) || []).length +
      " transactional assertions passed, 0 synthetic accounts left",
  );
});
