import { portalStores } from "./portal-stores.js";
// Both HTTPS entry points use the same encrypted sessions and shared counters.
export async function productionStores(origin, env = process.env) {
  if (!origin?.startsWith("https://")) throw Error("HTTPS required");
  if (new URL(origin).origin !== origin) throw Error("Invalid origin");
  if (env.CLINIC_STORE_KEY && !env.CLINIC_REDIS_URL) return portalStores(env);
  if (
    !env.CLINIC_REDIS_URL?.startsWith("rediss://") ||
    !/^[a-f0-9]{64}$/i.test(env.CLINIC_SESSION_KEY || "")
  )
    throw Error(
      "HTTPS requires a shared session store and dedicated session key",
    );
  const { createClient } = await import("redis");
  const { RedisStore } = await import("rate-limit-redis");
  const { sharedSessions, redisStore } = await import("./shared-sessions.js");
  const client = createClient({
    url: env.CLINIC_REDIS_URL,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: (n) => (n < 2 ? (n + 1) * 250 : false),
    },
  });
  client.on("error", () => console.error("Shared session service unavailable"));
  await client.connect();
  const shared = sharedSessions(
    redisStore(client),
    Buffer.from(env.CLINIC_SESSION_KEY, "hex"),
  );
  const limitStore = (n) =>
    new RedisStore({
      sendCommand: (...args) => client.sendCommand(args),
      prefix: "noori:limit:" + n + ":",
    });
  return { shared, limitStore, client };
}
