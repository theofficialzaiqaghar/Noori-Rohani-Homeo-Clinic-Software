import test from "node:test";
import assert from "node:assert/strict";
import { provider, clinicRef } from "../server/provider.js";

// Exercise the pinned Supabase SDK offline. The injected transport never uses the network.
// Only the synthetic HTTP responses in this file understand these fake tokens.
function simulatedAuth(enrolled) {
  const config = {
    url: "https://" + clinicRef + ".supabase.co",
    key: "sb_publishable_synthetic_test_only",
  };
  const factor = { id: "f1", factor_type: "totp", status: "verified" };
  const user = {
    id: "local-test-user",
    email_confirmed_at: "2026-01-01",
    factors: enrolled ? [factor] : [],
  };
  const events = [];
  function syntheticSession(aal) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = [
      { typ: "JWT", alg: "HS256" },
      { sub: user.id, exp, aal },
      "fixture",
    ]
      .map((x) => Buffer.from(JSON.stringify(x)).toString("base64url"))
      .join(".");
    return {
      access_token: token,
      refresh_token: "local-test-only",
      expires_in: 3600,
      expires_at: exp,
      token_type: "bearer",
      user,
    };
  }
  const transport = async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, config.url);
    const path = url.pathname.replace("/auth/v1/", "");
    events.push(path);
    if (path === "/rest/v1/rpc/clinic_begin_login")
      return Response.json(
        enrolled
          ? "f1"
          : JSON.parse(init.body).approval === "synthetic"
            ? "enroll"
            : null,
      );
    if (path === "/rest/v1/rpc/clinic_finish_login")
      return Response.json(JSON.parse(init.body).factor === "f1");
    if (path === "/rest/v1/branch_access")
      return Response.json([
        { role_code: "doctor", branches: { code: "surjani" } },
      ]);
    if (path === "settings")
      return Response.json({
        disable_signup: true,
        mailer_autoconfirm: false,
        external: { email: true, anonymous_users: false },
      });
    if (path === "token") return Response.json(syntheticSession("aal1"));
    if (path === "user") return Response.json(user);
    if (path === "factors")
      return Response.json({
        id: "f1",
        type: "totp",
        totp: { secret: "SYNTHETIC", qr_code: "<svg/>" },
      });
    if (path === "factors/f1/challenge") return Response.json({ id: "c1" });
    if (path === "factors/f1/verify") {
      const body = JSON.parse(init.body);
      assert.equal(body.challenge_id, "c1");
      assert.equal(body.code, "012345");
      user.factors = [factor];
      return Response.json(syntheticSession("aal2"));
    }
    if (path === "logout") return new Response(null, { status: 204 });
    throw Error("Unexpected SDK request");
  };
  return { authenticate: provider(config, transport), events, user };
}

for (const enrolled of [false, true]) {
  test(
    "offline Supabase SDK, " +
      (enrolled ? "existing TOTP" : "new TOTP") +
      ", verification and revocation",
    async () => {
      const sim = simulatedAuth(enrolled);
      const client = await sim.authenticate(
        "staff@example.invalid",
        "test-only",
      );
      assert.equal((await client.user()).id, sim.user.id);
      assert.equal(await client.assured(), false);
      assert.deepEqual(await client.grants(), []);
      if (!enrolled) assert.equal(await client.begin(), null);
      const pending = await client.begin(enrolled ? "" : "synthetic");
      assert.equal(pending.factorId, "f1");
      assert.equal(sim.events.includes("factors"), !enrolled);
      if (!enrolled) assert.match(pending.enrollment.qr, /^data:image\/svg/);
      assert(await client.verify("f1", "012345"));
      assert.equal((await client.user()).id, sim.user.id);
      assert(await client.assured());
      assert.deepEqual(await client.grants(), [
        { branch: "surjani", role: "doctor" },
      ]);
      sim.user.factors = [];
      assert.equal(await client.user(), null);
      await client.close();
      assert(sim.events.includes("logout"));
    },
  );
}
