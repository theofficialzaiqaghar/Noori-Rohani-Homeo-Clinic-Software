import { distributed } from "./distributed.js";
import { operations } from "./operations.js";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomBytes, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { BASE, idleSeconds } from "../common.js";
import { access, eligible } from "./access.js";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const maxLifetime = 8 * 60 * 60 * 1000;
const pendingLifetime = 5 * 60 * 1000;
const idle = idleSeconds * 1000;
const cookie = "noori_clinic_sid";
const fail = (res, status, error) => res.status(status).json({ error });
const close = (client) => {
  if (client)
    void client.close().catch(() => console.warn("Remote cleanup incomplete."));
};

export function application({
  origin,
  authenticate,
  shared,
  limitStore,
  now = Date.now,
}) {
  const app = express();
  app.enable("case sensitive routing");
  app.disable("x-powered-by");
  const secure = origin.startsWith("https:");
  const options = { httpOnly: true, secure, sameSite: "strict", path: BASE };
  if (secure && (!shared || !limitStore))
    throw Error("Shared session and rate limit stores required");
  if (secure) app.set("trust proxy", "loopback");
  const remote =
    shared && distributed({ shared, authenticate, options, cookie });
  const sessions = new Map();
  function expired(s) {
    return now() >= s.until || now() - s.last >= idle;
  }
  function discard(id) {
    const row = sessions.get(id);
    sessions.delete(id);
    close(row?.client);
  }
  const sweep = setInterval(() => {
    for (const [id, s] of sessions) if (expired(s)) discard(id);
  }, 30000);
  sweep.unref();
  app.locals.stop = () => {
    clearInterval(sweep);
    for (const id of sessions.keys()) discard(id);
  };

  function issue(res, fields, lifetime) {
    const id = randomBytes(32).toString("hex");
    const row = { ...fields, last: now(), until: now() + lifetime };
    sessions.set(id, row);
    res.cookie(cookie, id, { ...options, maxAge: lifetime });
    return row;
  }
  function describe(row, grants) {
    return {
      grants,
      remainingMs: Math.min(idle - (now() - row.last), row.until - now()),
    };
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          connectSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          fontSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      strictTransportSecurity: secure ? undefined : false,
    }),
  );
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
    if (req.get("host") !== new URL(origin).host)
      return fail(res, 403, "origin");
    next();
  });

  const api = express.Router();
  app.use(BASE + "/api", api);
  api.use((req, res, next) => {
    if (
      req.get("X-Clinic-Request") !== "1" ||
      (req.get("origin") && req.get("origin") !== origin) ||
      (req.method !== "GET" &&
        (req.get("origin") !== origin || !req.is("application/json")))
    ) {
      return fail(res, 403, "origin");
    }
    req.sid = (req.headers.cookie || "")
      .split(/;\s*/)
      .find((c) => c.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    if (req.sid && sessions.has(req.sid) && expired(sessions.get(req.sid)))
      discard(req.sid);
    next();
  });
  let limitIndex = 0;
  const limit = (n, windowMs, options = {}) =>
    rateLimit({
      ...(limitStore ? { store: limitStore(++limitIndex) } : {}),
      limit: n,
      windowMs,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "limited" },
      ...options,
    });
  const failedOnly = {
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) =>
      ![400, 401, 403].includes(res.statusCode),
  };
  const accountFailures = limit(8, 900000, {
    ...failedOnly,
    keyGenerator: (req) =>
      createHash("sha256")
        .update(
          typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "invalid",
        )
        .digest("hex"),
  });
  api.use(limit(600, 60_000));
  api.use("/work", express.json({ limit: "750kb", strict: true }));
  api.use(express.json({ limit: "2kb", strict: true }));
  api.get("/status", (_req, res) =>
    res.json({ configured: Boolean(authenticate) }),
  );
  api.post("/logout", async (req, res) => {
    if (remote) await remote.end(req.sid);
    discard(req.sid);
    res.clearCookie(cookie, options).status(204).end();
  });
  api.post(
    "/login",
    limit(80, 15 * 60_000, failedOnly),
    accountFailures,
    async (req, res) => {
      if (!authenticate) return fail(res, 503, "setup");
      const { email, password, approval = "" } = req.body || {};
      if (
        typeof email !== "string" ||
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== "string" ||
        !password.length ||
        password.length > 256 ||
        typeof approval !== "string" ||
        (approval !== "" &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
            approval,
          ))
      ) {
        return fail(res, 400, "invalid");
      }
      if (sessions.size >= 500) return fail(res, 503, "unavailable");
      let client;
      try {
        client = await authenticate(email, password);
        const user = await client?.user();
        const gate = eligible(user) ? await client.begin(approval) : null;
        if (gate?.mode === "owner_password") {
          const grants = access(user, await client.grants());
          if (
            !grants.length ||
            grants.some((g) => g.role !== "owner") ||
            !(await client.assured())
          ) {
            close(client);
            return fail(res, 401, "invalid");
          }
          for (const grant of grants)
            await client.operation(grant.branch, "login");
          if (remote) {
            await remote.start(
              req.sid,
              res,
              client,
              user.id,
              gate.mode,
              false,
              false,
            );
            return res.json({ grants, remainingMs: idle, challenge: false });
          }
          discard(req.sid);
          const active = issue(res, { client, userId: user.id }, maxLifetime);
          return res.json({ ...describe(active, grants), challenge: false });
        }
        if (!gate?.factorId) {
          close(client);
          return fail(res, 401, "invalid");
        }
        const { factorId, enrollment } = gate;
        if (remote)
          await remote.start(
            req.sid,
            res,
            client,
            user.id,
            factorId,
            Boolean(enrollment),
          );
        else {
          discard(req.sid);
          issue(
            res,
            { client, userId: user.id, factorId, pending: true, tries: 0 },
            pendingLifetime,
          );
        }
        res.json({ challenge: true, enrollment });
      } catch {
        close(client);
        fail(res, 503, "unavailable");
      }
    },
  );

  api.post("/verify", limit(75, 5 * 60_000, failedOnly), async (req, res) => {
    const row = sessions.get(req.sid);
    if (!remote && (!row?.pending || row.busy))
      return fail(res, 401, "expired");
    const code = req.body?.code;
    if (typeof code !== "string" || !/^\d{6}$/.test(code))
      return fail(res, 400, "code");
    if (remote) return remote.guard(req, res, null, true);
    row.busy = true;
    try {
      if (!(await row.client.verify(row.factorId, code))) {
        if (++row.tries >= 5) {
          discard(req.sid);
          return fail(res, 401, "expired");
        }
        return fail(res, 401, "code");
      }
      const user = await row.client.user();
      const grants = access(
        user,
        eligible(user) ? await row.client.grants() : [],
      );
      if (
        !grants.length ||
        user.id !== row.userId ||
        sessions.get(req.sid) !== row ||
        expired(row)
      ) {
        discard(req.sid);
        return fail(res, 401, "expired");
      }
      if (row.client.operation) {
        for (const grant of grants)
          await row.client.operation(grant.branch, "login");
      }
      sessions.delete(req.sid);
      const active = issue(
        res,
        { client: row.client, userId: user.id },
        maxLifetime,
      );
      res.json(describe(active, grants));
    } catch {
      discard(req.sid);
      fail(res, 503, "unavailable");
    } finally {
      row.busy = false;
    }
  });

  async function protect(req, res, next) {
    if (remote) return remote.guard(req, res, next, false);
    const row = sessions.get(req.sid);
    if (!row || row.pending) return fail(res, 401, "expired");
    try {
      const user = await row.client.user();
      const grants = access(
        user,
        eligible(user) ? await row.client.grants() : [],
      );
      if (
        !grants.length ||
        user.id !== row.userId ||
        !(await row.client.assured()) ||
        sessions.get(req.sid) !== row ||
        expired(row)
      ) {
        discard(req.sid);
        return fail(res, 401, "expired");
      }
      req.account = { row, grants };
      next();
    } catch {
      discard(req.sid);
      fail(res, 503, "unavailable");
    }
  }
  api.get("/session", protect, (req, res) =>
    res.json(describe(req.account.row, req.account.grants)),
  );
  api.post("/activity", protect, (req, res) => {
    req.account.row.last = now();
    res.json(describe(req.account.row, req.account.grants));
  });
  api.post("/work/:branch/:action", protect, operations);
  api.use((_req, res) => fail(res, 404, "missing"));

  app.use(
    BASE,
    express.static(dist, {
      index: false,
      redirect: false,
      cacheControl: false,
    }),
  );
  app.get(/^\/software_login_clinic(?:\/[^.]*)?$/, (_req, res) =>
    res.sendFile(dist + "index.html", { cacheControl: false }),
  );
  app.use((_req, res) => res.sendStatus(404));
  app.use((err, _req, res, _next) => {
    if (res.headersSent) return res.end();
    if (err.status === 400 || err.status === 413)
      return fail(res, err.status, "invalid");
    fail(res, 500, "unavailable");
  });
  return app;
}
