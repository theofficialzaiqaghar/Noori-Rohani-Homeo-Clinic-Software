import { createHmac } from "node:crypto";
import { readProject } from "./provider.js";
import { sharedSessions } from "./shared-sessions.js";

// Only the dedicated production server knows the store capability. Cookie
// handles, rate-limit identifiers and plaintext session tokens never go to the RPC.
export async function portalStores(env, transport = fetch) {
  const project = readProject(env);
  const key = env.CLINIC_STORE_KEY;
  const sessionKey = env.CLINIC_SESSION_KEY;
  if (
    !project ||
    !/^[a-f0-9]{64}$/.test(key || "") ||
    !/^[a-f0-9]{64}$/.test(sessionKey || "") ||
    key === sessionKey
  )
    throw Error("Invalid session configuration");
  const endpoint = project.url + "/rest/v1/rpc/clinic_runtime_op";
  const hash = (s) => createHmac("sha256", key).update(s).digest("hex");
  async function call(
    operation,
    handle = null,
    ms = null,
    expected = null,
    replacement = null,
  ) {
    const result = await transport(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(7000),
      headers: {
        "Content-Type": "application/json",
        apikey: project.key,
        "X-Clinic-Store": key,
      },
      body: JSON.stringify({
        operation,
        handle_key: handle,
        ttl_ms: ms,
        expected,
        replacement,
      }),
    });
    if (!result.ok) throw Error("Session service unavailable");
    return result.json();
  }
  if ((await call("ready")) !== true)
    throw Error("Session service unavailable");
  const store = {
    read: async (k) => (await call("read", hash(k))).value,
    remove: (k) => call("remove", hash(k)),
    cas: (k, before, after, ttl) =>
      call("cas", hash(k), Math.max(1, Math.floor(ttl)), before, after),
  };
  const limitStore = (n) => {
    const id = (k) => hash("limit:" + n + ":" + k);
    let windowMs;
    return {
      prefix: "noori:limit:" + n + ":",
      localKeys: false,
      init(opts) {
        windowMs = opts.windowMs;
      },
      async increment(k) {
        const result = await call("increment", id(k), windowMs);
        return {
          totalHits: result.totalHits,
          resetTime: new Date(result.until),
        };
      },
      async decrement(k) {
        await call("decrement", id(k));
      },
      async resetKey(k) {
        await call("reset", id(k));
      },
    };
  };
  return {
    shared: sharedSessions(store, Buffer.from(sessionKey, "hex")),
    limitStore,
  };
}
