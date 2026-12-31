import { isIP } from "node:net";
import { BASE, branches } from "../common.js";
import { application } from "./app.js";
import { authReady, provider, readProject } from "./provider.js";
import { productionStores } from "./production.js";

const simple = new Set([
  "status",
  "session",
  "login",
  "verify",
  "activity",
  "logout",
]);
function apiPath(req) {
  const url = new URL(req.url, "http://localhost");
  const prefix = BASE + "/api/";
  if (url.pathname.startsWith(prefix)) return url.pathname.slice(prefix.length);
  if (url.pathname !== "/api/clinic") return "";
  const field = (key) =>
    req.query?.[key] ??
    (url.searchParams.getAll(key).length === 1
      ? url.searchParams.get(key)
      : null);
  const op = field("op");
  if (simple.has(op)) return op;
  if (op !== "work") return "";
  const branch = field("branch"),
    action = field("action");
  return typeof branch === "string" && typeof action === "string"
    ? "work/" + branch + "/" + action
    : "";
}
const valid = (path) => {
  if (simple.has(path)) return true;
  const parts = path.split("/");
  return (
    parts.length === 3 &&
    parts[0] === "work" &&
    Object.hasOwn(branches, parts[1]) &&
    /^[a-zA-Z]+$/.test(parts[2])
  );
};
async function initialize(origin, env) {
  const project = readProject(env);
  if (!project || !(await authReady(project)))
    throw Error("Clinic configuration unavailable");
  const stores = await productionStores(origin, env);
  try {
    const app = application({
      origin,
      authenticate: provider(project),
      ...stores,
    });
    // Only the single, validated platform address is retained below.
    app.set("trust proxy", 1);
    return {
      app,
      ready: () => !stores.client || stores.client.isReady,
      close: () => {
        app.locals.stop();
        if (stores.client?.isOpen) stores.client.destroy();
      },
    };
  } catch (error) {
    if (stores.client?.isOpen) stores.client.destroy();
    throw error;
  }
}
export function createClinicHandler(env = process.env, init = initialize) {
  let instance;
  return async function clinic(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const fail = (code, error) => {
      res.statusCode = code;
      res.end(JSON.stringify({ error }));
    };
    let path;
    try {
      path = apiPath(req);
      if (!valid(path)) return fail(404, "missing");
      const origin = env.APP_ORIGIN;
      if (!origin?.startsWith("https://") || new URL(origin).origin !== origin)
        throw Error("Missing production origin");
      if (
        req.headers.host !== new URL(origin).host ||
        req.headers["x-clinic-request"] !== "1" ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.method !== "GET" && req.headers.origin !== origin)
      )
        return fail(403, "origin");
      const ip = req.headers["x-vercel-forwarded-for"];
      if (typeof ip !== "string" || !isIP(ip)) return fail(403, "origin");
      req.headers["x-forwarded-for"] = ip;
      delete req.headers.forwarded;
      if (!instance)
        instance = init(origin, env).catch((e) => {
          instance = null;
          throw e;
        });
      const service = await instance;
      if (!service.ready()) {
        instance = null;
        service.close();
        throw Error("Unavailable");
      }
      req.url = BASE + "/api/" + path;
      return service.app(req, res);
    } catch {
      if (path === "status" && req.method === "GET") {
        res.statusCode = 200;
        res.end(JSON.stringify({ configured: false }));
        return;
      }
      return fail(503, "unavailable");
    }
  };
}
