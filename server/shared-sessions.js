// Phase 3 preparation only. Not connected to the loopback launcher.
// A private Redis-compatible client must use TLS, a narrow ACL and bounded request timeouts.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { idleSeconds } from "../common.js";
const idle = idleSeconds * 1000;
const lifetime = 8 * 3600000;
const prefix = "noori:clinic:v1:";
const random = () => randomBytes(32).toString("hex");

// Commit only over the exact version previously read. Never revive deleted sessions.
export function redisStore(client) {
  const script =
    "if redis.call('GET',KEYS[1]) == ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'PX',ARGV[3]); return 1 end; return 0";
  return {
    read: (k) => client.sendCommand(["GET", k]),
    remove: (k) => client.sendCommand(["DEL", k]),
    async cas(k, before, after, ms) {
      const ttl = String(Math.max(1, Math.floor(ms)));
      if (before === null)
        return (
          (await client.sendCommand(["SET", k, after, "NX", "PX", ttl])) ===
          "OK"
        );
      return (
        Number(
          await client.sendCommand([
            "EVAL",
            script,
            "1",
            k,
            before,
            after,
            ttl,
          ]),
        ) === 1
      );
    },
  };
}
export function sharedSessions(store, key, now = Date.now) {
  if (!Buffer.isBuffer(key) || key.length !== 32)
    throw Error("A dedicated 32-byte session wrapping key is required");
  function address(id) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid handle");
    return prefix + createHash("sha256").update(id).digest("hex");
  }
  function seal(k, row) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(k));
    const body = Buffer.concat([
      c.update(JSON.stringify(row), "utf8"),
      c.final(),
    ]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
  }
  function open(k, value) {
    const b = Buffer.from(value, "base64url");
    const c = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    c.setAAD(Buffer.from(k));
    c.setAuthTag(b.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([c.update(b.subarray(28)), c.final()]).toString("utf8"),
    );
  }
  function ttl(row) {
    return Math.min(row.until, row.last + idle) - now();
  }
  function tokens(data) {
    if (
      typeof data?.access_token !== "string" ||
      !data.access_token ||
      typeof data.refresh_token !== "string" ||
      !data.refresh_token
    )
      throw Error("Incomplete session");
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
    };
  }
  return {
    async issue({
      userId,
      factorId,
      pending = false,
      enrolling = false,
      session,
    }) {
      if (!userId || !factorId) throw Error("Missing authenticated binding");
      const id = random(),
        k = address(id),
        last = now();
      const row = {
        userId,
        factorId,
        pending,
        enrolling,
        tries: 0,
        session: tokens(session),
        last,
        until: last + (pending ? 300000 : lifetime),
      };
      if (!(await store.cas(k, null, seal(k, row), ttl(row))))
        throw Error("Session creation failed");
      return id;
    },
    async consume(id) {
      const k = address(id),
        version = await store.read(k);
      if (!version) return null;
      const row = open(k, version);
      if (row.revoked) return null;
      if (row.locked) {
        await store.remove(k);
        return null;
      }
      if (!(await store.cas(k, version, seal(k, { revoked: true }), 1000))) {
        await store.remove(k);
        return null;
      }
      return ttl(row) > 0 ? row : null;
    },
    revoke: (id) => store.remove(address(id)),
    // Acquire exclusive refresh ownership. A failed worker leaves a short-lived tombstone,
    // never a second request using the same refresh token.
    async use(id, operation, { touch = false, pending = false } = {}) {
      const k = address(id),
        version = await store.read(k);
      if (!version) throw Error("Expired");
      const row = open(k, version);
      if (row.revoked) throw Error("Expired");
      if (row.locked) throw Error("Busy");
      if (row.pending !== pending || ttl(row) <= 0) throw Error("Expired");
      const lock = seal(k, { locked: true });
      if (!(await store.cas(k, version, lock, Math.min(ttl(row), 45000))))
        throw Error("Busy");
      const result = await operation({
        userId: row.userId,
        factorId: row.factorId,
        session: { ...row.session },
        pending,
        enrolling: row.enrolling,
        tries: row.tries,
      });
      if (
        ttl(row) <= 0 ||
        !result ||
        result.userId !== row.userId ||
        result.factorId !== row.factorId
      )
        throw Error("Expired");
      row.session = tokens(result.session);
      if (pending) {
        if (result.verified === true) {
          const rotatedId = await this.issue({
            ...row,
            enrolling: false,
            pending: false,
          });
          if (!(await store.cas(k, lock, seal(k, { revoked: true }), 1000))) {
            await this.revoke(rotatedId);
            throw Error("Expired");
          }
          return { rotatedId };
        }
        if (++row.tries >= 5) throw Error("Expired");
      }
      if (touch && !pending) row.last = now();
      if (!(await store.cas(k, lock, seal(k, row), ttl(row))))
        throw Error("Expired");
      return { remainingMs: ttl(row) };
    },
  };
}
