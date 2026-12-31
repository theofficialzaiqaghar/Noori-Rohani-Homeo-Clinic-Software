import { access, eligible } from "./access.js";
import { idleSeconds } from "../common.js";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export function distributed({ shared, authenticate, options, cookie }) {
  const valid = (id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
  const expired = (res) => res.status(401).json({ error: "expired" });
  const restore = async (row) => {
    const c = await authenticate(null, null, row);
    if (!c) throw Error("Expired");
    return c;
  };
  async function end(id) {
    if (!valid(id)) return;
    const row = await shared.consume(id);
    if (row) await (await restore(row)).close();
  }
  async function use(id, op, options) {
    for (let i = 0; ; i++) {
      try {
        return await shared.use(id, op, options);
      } catch (e) {
        if (e.message !== "Busy" || i >= 24) throw e;
        await wait(180);
      }
    }
  }
  async function guard(req, res, next, pending) {
    if (!valid(req.sid)) return expired(res);
    let client,
      grants,
      verified = false;
    try {
      const result = await use(
        req.sid,
        async (row) => {
          client = await restore(row);
          if (pending) {
            verified = await client.verify(row.factorId, req.body.code);
            if (!verified) return { ...row, session: await client.tokens() };
          }
          const user = await client.user();
          grants = access(user, eligible(user) ? await client.grants() : []);
          if (
            user?.id !== row.userId ||
            !grants.length ||
            !(await client.assured())
          )
            throw Error("Expired");
          if (pending)
            for (const g of grants) await client.operation(g.branch, "login");
          return { ...row, verified, session: await client.tokens() };
        },
        { pending, touch: req.path === "/activity" },
      );
      if (pending) {
        if (!verified) return res.status(401).json({ error: "code" });
        res.cookie(cookie, result.rotatedId, { ...options, maxAge: 28800000 });
        return res.json({ grants, remainingMs: idleSeconds * 1000 });
      }
      const last = Date.now();
      req.account = {
        row: { client, last, until: last + result.remainingMs },
        grants,
      };
      return next();
    } catch (e) {
      if (e.message === "Busy")
        return res.status(503).json({ error: "unavailable" });
      if (client)
        await client
          .close()
          .catch(() => console.warn("Remote cleanup incomplete."));
      return expired(res);
    }
  }
  return {
    end,
    guard,
    async start(id, res, client, userId, factorId, enrolling, pending = true) {
      await end(id);
      const token = await shared.issue({
        userId,
        factorId,
        pending,
        enrolling,
        session: await client.tokens(),
      });
      res.cookie(cookie, token, {
        ...options,
        maxAge: pending ? 300000 : 28800000,
      });
    },
  };
}
