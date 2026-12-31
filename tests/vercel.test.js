import { test } from "node:test";
import assert from "node:assert/strict";
import { request, createServer } from "node:http";
import { once } from "node:events";
import { MemoryStore } from "express-rate-limit";
import { readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { application } from "../server/app.js";
import { sharedSessions } from "../server/shared-sessions.js";
import { createClinicHandler } from "../server/vercel.js";
import { productionStores } from "../server/production.js";
import { BASE } from "../common.js";

const origin = "https://clinic.example.invalid";
const config = JSON.parse(readFileSync("vercel.json", "utf8"));
test("clinic deployment maps the root, sign-in, deep links and real Vite asset names separately", () => {
  assert.equal(
    config.redirects.find((r) => r.source === "/").destination,
    BASE + "/",
  );
  const routes = config.rewrites;
  for (const prefix of [BASE, BASE + "/"])
    assert.equal(
      routes.find((r) => r.source === prefix).destination,
      "/index.html",
    );
  const pages = routes.find((r) => r.source.includes(":page("));
  for (const page of [
    "activate",
    "dashboard",
    "patients",
    "visits",
    "prescriptions",
    "expenses",
    "inventory",
    "reports",
  ])
    assert(pages.source.split("(")[1].slice(0, -1).split("|").includes(page));
  assert.equal(
    routes.find((r) => r.source === BASE + "/assets/:file").destination,
    "/assets/:file",
  );
  assert.equal(
    routes.find((r) => r.source === BASE + "/noori.png").destination,
    "/noori.png",
  );
  assert.equal(
    routes.filter(
      (r) =>
        r.source.startsWith(BASE + "/api/") &&
        r.destination.startsWith("/api/clinic?"),
    ).length,
    2,
  );
  const html = readFileSync("dist/index.html", "utf8");
  const refs = Array.from(
    html.matchAll(/(?:src|href)="([^"]+)"/g),
    (m) => m[1],
  );
  assert(
    refs.some((p) => p.endsWith(".css")) && refs.some((p) => p.endsWith(".js")),
  );
  for (const ref of refs) {
    assert(ref.startsWith(BASE + "/"));
    assert(existsSync("dist" + ref.slice(BASE.length)), ref);
  }
});
async function run(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return (path, body, cookie = "", extra = {}) =>
    new Promise((resolve, reject) => {
      let req = request(
        {
          host: "127.0.0.1",
          port: server.address().port,
          path,
          method: body ? "POST" : "GET",
          headers: {
            host: new URL(origin).host,
            origin,
            cookie,
            "x-vercel-forwarded-for": "192.0.2.1",
            "x-forwarded-for": "untrusted",
            "x-clinic-request": "1",
            "content-type": "application/json",
            ...extra,
          },
        },
        (res) => {
          let data = "";
          res.on("data", (d) => (data += d));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              cookie: res.headers["set-cookie"]?.[0],
              data: data ? JSON.parse(data) : null,
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
}
test("empty server settings never start a password or session fallback", async (t) => {
  const call = await run(t, createClinicHandler({ APP_ORIGIN: origin }));
  assert.deepEqual((await call("/api/clinic?op=status")).data, {
    configured: false,
  });
  assert.equal((await call(BASE + "/api/login", {})).status, 503);
  await assert.rejects(productionStores(origin, {}));
  await assert.rejects(productionStores("http://example.invalid", {}));
});
test("Vercel routes reach the secured Express API, preserve cookies and deny tampered requests", async (t) => {
  let instances = 0;
  const memory = new Map();
  const shared = sharedSessions(
    {
      read: (k) => memory.get(k),
      remove: (k) => memory.delete(k),
      cas(k, b, a) {
        if ((memory.get(k) ?? null) !== b) return false;
        memory.set(k, a);
        return true;
      },
    },
    randomBytes(32),
  );
  const authenticate = async () => ({
    user: async () => ({ id: "test", email_confirmed_at: "2026-01-01" }),
    grants: async () => [{ branch: "surjani", role: "owner" }],
    assured: async () => true,
    begin: async () => ({ mode: "owner_password" }),
    tokens: async () => ({
      access_token: "test-only",
      refresh_token: "test-only",
    }),
    close: async () => {},
    operation: async (branch, op) => ({ branch, op }),
  });
  const handler = createClinicHandler({ APP_ORIGIN: origin }, async () => {
    instances++;
    const app = application({
      origin,
      shared,
      authenticate,
      limitStore: () => new MemoryStore(),
    });
    app.set("trust proxy", 1);
    t.after(() => app.locals.stop());
    return { app, ready: () => true };
  });
  const call = await run(t, handler);
  const status = "/api/clinic?op=status";
  assert.equal(
    (await call(status, null, "", { host: "wrong.invalid" })).status,
    403,
  );
  assert.equal(
    (await call(status, null, "", { "x-vercel-forwarded-for": "invalid" }))
      .status,
    403,
  );
  assert.equal(
    (await call(status, null, "", { "x-clinic-request": "0" })).status,
    403,
  );
  assert.equal(
    (
      await call("/api/clinic?op=login", {}, "", {
        origin: "https://other.invalid",
      })
    ).status,
    403,
  );
  assert.equal((await call("/api/clinic?op=..")).status, 404);
  assert.equal(instances, 0);
  assert.equal((await call(status)).data.configured, true);
  assert.equal((await call(BASE + "/api/session")).status, 401);
  const logged = await call("/api/clinic?op=login", {
    email: "test@example.invalid",
    password: "test-only",
  });
  assert.equal(logged.status, 200);
  assert.match(
    logged.cookie,
    /Path=\/software_login_clinic.*HttpOnly.*Secure.*SameSite=Strict/,
  );
  const cookie = logged.cookie.split(";")[0];
  assert.equal((await call(BASE + "/api/session", null, cookie)).status, 200);
  const read = await call(
    "/api/clinic?op=work&branch=surjani&action=read",
    {},
    cookie,
  );
  assert.deepEqual(read.data.data, { branch: "surjani", op: "read" });
  assert.equal(
    (await call(BASE + "/api/work/liaquatabad/read", {}, cookie)).status,
    403,
  );
  assert.equal((await call(BASE + "/api/logout", {}, cookie)).status, 204);
  assert.equal((await call(BASE + "/api/session", null, cookie)).status, 401);
  assert.equal(instances, 1);
});
