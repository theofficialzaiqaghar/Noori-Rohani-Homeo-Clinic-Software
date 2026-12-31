import { createServer } from "node:http";
import { once } from "node:events";
import { application } from "../server/app.js";
import { BASE } from "../common.js";

// Only loaded by tests, never from the application entry points.
export async function fixture(options = {}) {
  const state = {
    now: Date.now(),
    assured: true,
    closed: 0,
    user: {
      id: "synthetic-staff",
      email_confirmed_at: "2026-01-01",
    },
    memberships: [
      { branch: "surjani", role: "owner" },
      { branch: "liaquatabad", role: "doctor" },
    ],
    approvalUsed: false,
  };
  async function authenticate(email, password, restored) {
    if (restored) {
      email = "staff@example.invalid";
      password = "test-only";
    }
    if (email !== "staff@example.invalid" || password !== "test-only")
      return null;
    return {
      tokens: async () => ({
        access_token: "synthetic-access",
        refresh_token: "synthetic-refresh",
      }),
      user: async () => state.user,
      grants: async () => state.memberships,
      async operation(branch, op, x) {
        if (options.operation) return options.operation(branch, op, x);
        if (op === "login") return {};
        if (op !== "read") throw Error("No mock write provider");
        const role = state.memberships.find((g) => g.branch === branch).role;
        return {
          branch: { code: branch, name: branch },
          role,
          me: state.user.id,
          account: { name: "Synthetic test", email },
          attribution: {},
        };
      },
      begin: async (approval) => {
        if (!state.memberships.length) return null;
        if (state.direct) return { mode: "owner_password" };
        if (options.enrollment) {
          if (
            approval !== "abc12345-1111-4111-8111-111111111111" ||
            state.approvalUsed
          )
            return null;
          state.approvalUsed = true;
        }
        return { factorId: "factor", enrollment: options.enrollment };
      },
      verify: async (id, code) => id === "factor" && code === "012345",
      assured: async () => state.assured,
      close: async () => {
        state.closed++;
      },
    };
  }
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const app = application({
    origin,
    authenticate: options.offline ? null : authenticate,
    shared: options.shared,
    now: () => state.now,
  });
  server.on("request", app);
  const url = origin + BASE;
  async function call(path, body, cookie = "", headers = {}) {
    return fetch(url + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        origin,
        cookie,
        "Content-Type": "application/json",
        "X-Clinic-Request": "1",
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
  }
  return {
    state,
    url,
    origin,
    call,
    close() {
      app.locals.stop();
      server.close();
      server.closeAllConnections();
    },
  };
}
