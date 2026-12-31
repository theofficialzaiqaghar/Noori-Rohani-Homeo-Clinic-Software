import { productionStores } from "./production.js";
import { existsSync } from "node:fs";
import { application } from "./app.js";
import { provider, readProject, authReady } from "./provider.js";
import { BASE } from "../common.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const port = Number(process.env.PORT || 5187);
const local = "http://127.0.0.1:" + port;
const origin = process.env.APP_ORIGIN || local;
const secure = origin.startsWith("https://");
const { shared, limitStore } = secure ? await productionStores(origin) : {};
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
