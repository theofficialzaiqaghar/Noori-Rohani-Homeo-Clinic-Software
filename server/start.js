import { existsSync } from "node:fs";
import { application } from "./app.js";
import { provider, readProject, authReady } from "./provider.js";
import { BASE } from "../common.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const port = Number(process.env.PORT || 5187);
const local = "http://127.0.0.1:" + port;
const origin = process.env.APP_ORIGIN || local;
const secure = origin.startsWith("https://");
let shared, limitStore;
if (secure) {
  if (
    new URL(origin).origin !== origin ||
    !process.env.CLINIC_REDIS_URL?.startsWith("rediss://") ||
    !/^[a-f0-9]{64}$/i.test(process.env.CLINIC_SESSION_KEY || "")
  )
    throw Error(
      "HTTPS requires private TLS Redis and a dedicated 32 byte hex key",
    );
  const { createClient } = await import("redis");
  const { RedisStore } = await import("rate-limit-redis");
  const { sharedSessions, redisStore } = await import("./shared-sessions.js");
  const client = createClient({
    url: process.env.CLINIC_REDIS_URL,
    disableOfflineQueue: true,
    socket: { connectTimeout: 5000 },
  });
  client.on("error", () => console.error("Shared session service unavailable"));
  await client.connect();
  shared = sharedSessions(
    redisStore(client),
    Buffer.from(process.env.CLINIC_SESSION_KEY, "hex"),
  );
  limitStore = (n) =>
    new RedisStore({
      sendCommand: (...args) => client.sendCommand(args),
      prefix: "noori:limit:" + n + ":",
    });
}
if (
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  (!secure && origin !== local) ||
  (process.env.NODE_ENV === "production" && !secure)
) {
  throw new Error(
    "Expected a clinic loopback origin or a secure origin with shared storage.",
  );
}
const project = readProject(process.env);
if (process.argv.includes("--dev")) {
  const { build } = await import("vite");
  const watcher = await build({ build: { watch: {} } });
  await new Promise((resolve, reject) =>
    watcher.on("event", (event) => {
      if (event.code === "END") resolve();
      if (event.code === "ERROR") reject(event.error);
    }),
  );
}
if (!existsSync("dist/index.html"))
  throw new Error("Run npm run build in the new clinic directory first.");
const enabled = await authReady(project);
const app = application({
  origin,
  shared,
  limitStore,
  authenticate: enabled ? provider(project) : null,
});
const server = app.listen(port, "127.0.0.1", () => {
  console.log(origin + BASE + "/");
  if (!enabled)
    console.log(
      "Clinic authorization prerequisites pending. Sign-in is disabled.",
    );
});
process.once("SIGINT", () => {
  app.locals.stop();
  server.close(() => process.exit(0));
});
