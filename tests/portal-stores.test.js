import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { initDb } from "./pg.js";
import { portalStores } from "../server/portal-stores.js";

test("Private database store rejects guests and shares encrypted sessions and atomic counters between workers", async (t) => {
  const db = await initDb();
  t.after(() => db.close());
  const env = {
    SUPABASE_URL: "https://ppnueidqvbpcuqvipcjl.supabase.co",
    SUPABASE_PROJECT_REF: "ppnueidqvbpcuqvipcjl",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_123456789012345678901234",
    CLINIC_STORE_KEY: randomBytes(32).toString("hex"),
    CLINIC_SESSION_KEY: randomBytes(32).toString("hex"),
  };
  await db.query(
    "insert into clinic_runtime.credentials(fingerprint) values(decode($1,'hex'))",
    [createHash("sha256").update(env.CLINIC_STORE_KEY).digest("hex")],
  );
  const rpc = (token, body) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role anon");
      await tx.query("select set_config('request.headers',$1,true)", [
        JSON.stringify({ "x-clinic-store": token }),
      ]);
      const { operation, handle_key, ttl_ms, expected, replacement } = body;
      return (
        await tx.query("select public.clinic_runtime_op($1,$2,$3,$4,$5) v", [
          operation,
          handle_key,
          ttl_ms,
          expected,
          replacement,
        ])
      ).rows[0].v;
    });
  for (const token of [undefined, "", "0".repeat(64)])
    await assert.rejects(rpc(token, { operation: "ready" }), { code: "42501" });
  for (const role of ["anon", "authenticated"])
    for (const table of ["credentials", "sessions", "throttles"])
      await assert.rejects(
        db.transaction(async (tx) =>
          tx.exec(
            "set local role " +
              role +
              "; select * from clinic_runtime." +
              table,
          ),
        ),
        { code: "42501" },
      );
  const client = () =>
    portalStores(env, async (url, opt) => {
      assert.equal(url, env.SUPABASE_URL + "/rest/v1/rpc/clinic_runtime_op");
      assert.equal(opt.redirect, "error");
      const res = await rpc(
        opt.headers["X-Clinic-Store"],
        JSON.parse(opt.body),
      );
      return { ok: true, json: async () => res };
    });
  const a = await client(),
    b = await client();
  let sid = await a.shared.issue({
    userId: "qa",
    factorId: "owner_password",
    session: {
      access_token: "synthetic-access",
      refresh_token: "synthetic-refresh",
    },
  });
  const rows = (await db.query("select * from clinic_runtime.sessions")).rows;
  assert.equal(rows.length, 1);
  assert(!JSON.stringify(rows).includes(sid));
  assert(!JSON.stringify(rows).includes("synthetic"));
  assert.equal(
    await rpc(env.CLINIC_STORE_KEY, {
      operation: "cas",
      handle_key: rows[0].handle,
      ttl_ms: 3000,
      expected: "wrong",
      replacement: "x".repeat(40),
    }),
    false,
  );
  let result = await b.shared.use(sid, async (row) => row, {
    pending: false,
    touch: true,
  });
  assert(result.remainingMs > 0);
  await a.shared.revoke(sid);
  await assert.rejects(
    b.shared.use(sid, async (row) => row, { pending: false }),
    /Expired/,
  );
  const x = a.limitStore(1),
    y = b.limitStore(1);
  for (const store of [x, y]) store.init({ windowMs: 10000 });
  assert.equal((await x.increment("synthetic")).totalHits, 1);
  assert.equal((await y.increment("synthetic")).totalHits, 2);
  await x.decrement("synthetic");
  assert.equal((await y.increment("synthetic")).totalHits, 2);
  await db.exec(
    "update clinic_runtime.throttles set expires=now()-interval '1 minute'",
  );
  assert.equal((await x.increment("synthetic")).totalHits, 1);
  await y.resetKey("synthetic");
  assert.equal(
    (await db.query("select * from clinic_runtime.throttles")).rows.length,
    0,
  );
});
