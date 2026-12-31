import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./fixture.js";
import { access } from "../server/access.js";
import { authReady, readProject, clinicRef } from "../server/provider.js";
import { BASE, idleSeconds } from "../common.js";

const credentials = { email: "staff@example.invalid", password: "test-only" };
const extract = (res) => res.headers.get("set-cookie")?.split(";")[0];
async function start(t, options) {
  const f = await fixture(options);
  t.after(() => f.close());
  return f;
}
async function signin(f) {
  const pending = extract(await f.call("login", credentials));
  const response = await f.call("verify", { code: "012345" }, pending);
  assert.equal(response.status, 200);
  return extract(response);
}

test("empty config is offline and incomplete, excluded, or secret-key configs fail closed", () => {
  assert.equal(readProject({}), null);
  const config = {
    SUPABASE_URL: "https://" + clinicRef + ".supabase.co",
    SUPABASE_PROJECT_REF: clinicRef,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_only_value",
  };
  assert.ok(readProject(config));
  for (const change of [
    { SUPABASE_URL: "https://other.invalid" },
    {
      SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
      SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
    },
    { SUPABASE_PROJECT_REF: "" },
    { SUPABASE_PUBLISHABLE_KEY: "sb_secret_invalid" },
    {
      SUPABASE_PROJECT_REF: "kvymzmywbxtpklcbhclh",
      SUPABASE_URL: "https://kvymzmywbxtpklcbhclh.supabase.co",
    },
  ])
    assert.throws(() => readProject({ ...config, ...change }));
});
test("unconfigured project denies authentication, including test credentials", async (t) => {
  const f = await start(t, { offline: true });
  assert.equal((await f.call("login", credentials)).status, 503);
  assert.equal((await f.call("session")).status, 401);
});
test("only the dedicated base and descendants serve HTML, APIs and missing assets never return the shell", async (t) => {
  const f = await start(t);
  for (const path of ["", "/", "/dashboard", "/reports"]) {
    const r = await fetch(f.url + path);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.match(
      r.headers.get("content-security-policy"),
      /frame-ancestors 'none'/,
    );
    assert.match(await r.text(), /software_login_clinic\/assets/);
  }
  for (const path of [
    "/",
    "/admin",
    "/api/public/site",
    BASE + "_other",
    BASE + "/assets/missing.js",
    BASE + "/.env",
  ]) {
    assert.equal((await fetch(f.origin + path)).status, 404);
  }
  assert.equal((await f.call("missing")).status, 404);
});
test("origin checks, missing custom header, malformed input, and bad credentials", async (t) => {
  const f = await start(t);
  assert.equal(
    (
      await f.call("login", credentials, "", {
        origin: "https://example.invalid",
      })
    ).status,
    403,
  );
  assert.equal(
    (await f.call("login", credentials, "", { "X-Clinic-Request": "" })).status,
    403,
  );
  assert.equal(
    (await f.call("login", { email: [], password: "anything" })).status,
    400,
  );
  assert.equal(
    (await f.call("login", { ...credentials, password: "wrong" })).status,
    401,
  );
});
test("metadata cannot confer privileges, only valid RLS grants are accepted", async (t) => {
  const f = await start(t);
  f.state.user.user_metadata = {
    noori_active: true,
    noori_branch_roles: { surjani: "owner" },
  };
  f.state.memberships = [];
  for (const profile of [
    {},
    {
      noori_active: true,
      noori_branch_roles: { unknown: "owner", surjani: "root" },
    },
    { noori_active: false, noori_branch_roles: { surjani: "owner" } },
  ]) {
    f.state.user.app_metadata = profile;
    assert.equal(
      (await f.call("login", { ...credentials, role: "owner" })).status,
      401,
    );
  }
  for (const role of ["doctor", "receptionist", "accountant", "owner"]) {
    f.state.user.app_metadata = {
      noori_active: true,
      noori_branch_roles: { surjani: role },
    };
    assert.deepEqual(access(f.state.user), []);
    const grants = access(f.state.user, [{ branch: "surjani", role }]);
    assert.deepEqual(grants, [{ branch: "surjani", role }]);
    assert.deepEqual(access(f.state.user, [{ branch: "unknown", role }]), []);
  }
});
test("MFA is mandatory, rotates the cookie, blocks replay, logout clears session", async (t) => {
  const f = await start(t);
  const login = await f.call("login", credentials);
  const pending = extract(login);
  assert.deepEqual(await login.json(), { challenge: true });
  assert.equal((await f.call("session", null, pending)).status, 401);
  const response = await f.call("verify", { code: "012345" }, pending);
  const cookie = extract(response);
  assert.notEqual(cookie, pending);
  assert.match(
    response.headers.get("set-cookie"),
    /Path=\/software_login_clinic;.*HttpOnly; SameSite=Strict/,
  );
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(
    (await f.call("verify", { code: "012345" }, pending)).status,
    401,
  );
  assert.equal((await f.call("session", null, cookie)).status, 200);
  assert.equal((await f.call("logout", {}, cookie)).status, 204);
  assert.equal((await f.call("session", null, cookie)).status, 401);
  assert.equal(f.state.closed, 1);
});
test("failed MFA attempts and five-minute challenge expiry", async (t) => {
  const f = await start(t);
  let sid = extract(await f.call("login", credentials));
  for (let i = 0; i < 5; i++)
    assert.equal((await f.call("verify", { code: "000000" }, sid)).status, 401);
  assert.equal((await f.call("verify", { code: "012345" }, sid)).status, 401);
  sid = extract(await f.call("login", credentials));
  f.state.now += 300000;
  assert.equal((await f.call("verify", { code: "012345" }, sid)).status, 401);
});
test("server enforces branch and role boundaries and rechecks changes", async (t) => {
  const f = await start(t);
  const sid = await signin(f);
  const check = async (path) => (await f.call("work/" + path, {}, sid)).status;
  assert.equal(await check("surjani/read"), 200);
  assert.equal(await check("liaquatabad/expense"), 403);
  assert.equal(await check("other/read"), 403);
  assert.equal(
    (await f.call("branch/surjani/access-review", null, sid)).status,
    404,
  );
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
    assert.equal(await check("surjani/" + op), 403);
  f.state.memberships[0].role = "doctor";
  assert.equal(await check("surjani/expense"), 403);
  f.state.memberships = [];
  assert.equal(await check("surjani/read"), 401);
});
test("loss of MFA assurance ends access", async (t) => {
  const f = await start(t);
  const sid = await signin(f);
  f.state.assured = false;
  assert.equal((await f.call("session", null, sid)).status, 401);
});
test("passive checks cannot prolong idle sessions", async (t) => {
  const f = await start(t);
  const sid = await signin(f);
  f.state.now += idleSeconds * 1000 - 1;
  assert.equal((await f.call("session", null, sid)).status, 200);
  f.state.now++;
  assert.equal((await f.call("activity", {}, sid)).status, 401);
});
test("active use still ends after eight hours", async (t) => {
  const f = await start(t);
  const sid = await signin(f);
  for (let i = 0; i < 47; i++) {
    f.state.now += 600000;
    assert.equal((await f.call("activity", {}, sid)).status, 200);
  }
  f.state.now += 600000;
  assert.equal((await f.call("activity", {}, sid)).status, 401);
});
test("8 failures lock one normalized account, other accounts on the same IP still work", async (t) => {
  const f = await start(t);
  for (let i = 0; i < 8; i++)
    assert.equal(
      (
        await f.call("login", {
          ...credentials,
          email: "other@example.invalid",
        })
      ).status,
      401,
    );
  assert.equal(
    (await f.call("login", { ...credentials, email: "OTHER@example.invalid" }))
      .status,
    429,
  );
  await signin(f);
});
test("shared IP can perform 20 successful sign-ins and sign-outs", async (t) => {
  const f = await start(t);
  for (let i = 0; i < 20; i++)
    assert.equal((await f.call("logout", {}, await signin(f))).status, 204);
});
test("first-time enrollment requires one-use supervisor approval", async (t) => {
  const f = await start(t, { enrollment: { secret: "SYNTHETIC" } });
  const payload = {
    ...credentials,
    approval: "abc12345-1111-4111-8111-111111111111",
  };
  assert.equal((await f.call("login", credentials)).status, 401);
  const pending = await f.call("login", payload);
  assert.equal(pending.status, 200);
  assert.equal((await f.call("session", null, extract(pending))).status, 401);
  assert.equal((await f.call("login", payload)).status, 401);
});
test("startup rejects open registration and unreachable Auth settings", async () => {
  const config = {
    url: "https://" + clinicRef + ".supabase.co",
    key: "sb_publishable_synthetic_test_only",
  };
  const status = (disable_signup, anonymous) =>
    authReady(config, async () =>
      Response.json({
        disable_signup,
        mailer_autoconfirm: false,
        external: { email: true, anonymous_users: anonymous },
      }),
    );
  assert.equal(await status(false, false), false);
  assert.equal(await status(true, true), false);
  assert.equal(await status(true, undefined), false);
  assert.equal(await status(true, false), true);
  assert.equal(
    await authReady(config, async () => {
      throw Error();
    }),
    false,
  );
});
