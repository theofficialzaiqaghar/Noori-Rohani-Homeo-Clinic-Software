import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.js";
import { sharedSessions } from "../server/shared-sessions.js";
import { randomBytes } from "node:crypto";
import { cleanImage } from "../server/operations.js";
import { readFileSync } from "node:fs";
test("two portal workers rotate encrypted sessions, check roles and revoke", async (t) => {
  const map = new Map();
  const key = randomBytes(32);
  const store = {
    read: (k) => map.get(k),
    remove: (k) => map.delete(k),
    cas(k, v, n) {
      if ((map.get(k) ?? null) !== v) return false;
      map.set(k, n);
      return true;
    },
  };
  const a = await fixture({ shared: sharedSessions(store, key) }),
    b = await fixture({ shared: sharedSessions(store, key) });
  t.after(() => {
    a.close();
    b.close();
  });
  const cookie = (r) => r.headers.get("set-cookie").split(";")[0];
  const pre = cookie(
    await a.call("login", {
      email: "staff@example.invalid",
      password: "test-only",
    }),
  );
  assert.equal((await b.call("session", null, pre)).status, 401);
  const r = await b.call("verify", { code: "012345" }, pre);
  assert.equal(r.status, 200);
  const sid = cookie(r);
  assert.notEqual(pre, sid);
  assert.equal((await a.call("work/liaquatabad/expense", {}, sid)).status, 403);
  assert.equal((await a.call("work/surjani/read", {}, sid)).status, 200);
  assert.equal((await a.call("work/surjani/notAllowed", {}, sid)).status, 403);
  assert.equal(
    (await a.call("work/surjani/stock", { branch_id: "other" }, sid)).status,
    400,
  );
  assert.equal((await b.call("logout", {}, sid)).status, 204);
  assert.equal((await a.call("session", null, sid)).status, 401);
  assert(!JSON.stringify([...map]).includes("synthetic-refresh"));
});
test("receipt decoder re-encodes PNG and rejects active content, malformed and oversized uploads", async () => {
  const encoded = await cleanImage(
    readFileSync("public/noori.png").toString("base64"),
  );
  assert.equal(
    Buffer.from(encoded, "base64").subarray(0, 3).toString("hex"),
    "ffd8ff",
  );
  for (const value of [
    "data:abc",
    "A".repeat(720001),
    Buffer.from('<svg onload="alert(1)"/>').toString("base64"),
    "/9j/AA==",
  ])
    await assert.rejects(cleanImage(value));
});
