import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { sharedSessions } from "../server/shared-sessions.js";
const row = {
  userId: "synthetic",
  factorId: "synthetic-factor",
  session: {
    access_token: "synthetic-access",
    refresh_token: "synthetic-refresh",
  },
};
function setup() {
  const data = new Map(),
    key = randomBytes(32);
  let time = 0;
  const store = {
    read: (k) => data.get(k) ?? null,
    remove: (k) => data.delete(k),
    cas(k, expected, next) {
      if ((data.get(k) ?? null) !== expected) return false;
      data.set(k, next);
      return true;
    },
  };
  const make = () => sharedSessions(store, key, () => time);
  return { a: make(), b: make(), data, advance: (ms) => (time += ms) };
}
test("two prepared session clients share encrypted state and rotate after MFA", async () => {
  const { a, b, data } = setup();
  const old = await a.issue({ ...row, pending: true });
  assert(!JSON.stringify([...data]).includes("synthetic"));
  assert(!JSON.stringify([...data]).includes(old));
  await assert.rejects(
    b.use(old, (x) => x),
    /Expired/,
  );
  const { rotatedId } = await b.use(old, (x) => ({ ...x, verified: true }), {
    pending: true,
  });
  assert.notEqual(old, rotatedId);
  await assert.rejects(a.use(old, (x) => x));
  await a.use(rotatedId, (x) => ({
    ...x,
    session: { ...x.session, refresh_token: "rotated" },
  }));
  await b.use(rotatedId, (x) => {
    assert.equal(x.session.refresh_token, "rotated");
    return x;
  });
  await a.revoke(rotatedId);
  await assert.rejects(
    b.use(rotatedId, (x) => x),
    /Expired/,
  );
});
test("simultaneous refresh is serialized and a revoked session stays revoked", async () => {
  const { a, b } = setup(),
    id = await a.issue(row);
  await assert.rejects(
    a.use(id, async (x) => {
      await assert.rejects(
        b.use(id, (y) => y),
        /Busy/,
      );
      await b.revoke(id);
      return x;
    }),
    /Expired/,
  );
  await assert.rejects(
    b.use(id, (x) => x),
    /Expired/,
  );
});
test("shared records enforce idle, pending and absolute deadlines independent of store cleanup", async () => {
  const { a, b, advance } = setup();
  const pending = await a.issue({ ...row, pending: true });
  advance(300000);
  await assert.rejects(
    b.use(pending, (x) => x, { pending: true }),
    /Expired/,
  );
  const id = await a.issue(row);
  advance(900000);
  await assert.rejects(
    b.use(id, (x) => x),
    /Expired/,
  );
  const active = await b.issue(row);
  for (let i = 0; i < 47; i++) {
    advance(600000);
    await a.use(active, (x) => x, { touch: true });
  }
  advance(600000);
  await assert.rejects(
    b.use(active, (x) => x),
    /Expired/,
  );
});
