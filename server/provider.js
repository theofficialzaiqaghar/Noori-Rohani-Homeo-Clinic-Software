import { createClient } from "@supabase/supabase-js";

// Pinned independently of environment variables. Changing the target requires code review.
export const clinicRef = "ppnueidqvbpcuqvipcjl";
const allowedOrigin = "https://" + clinicRef + ".supabase.co";
export function readProject(env) {
  const {
    SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_PROJECT_REF: ref,
  } = env;
  if (!url && !key && !ref) return null;
  if (
    ref !== clinicRef ||
    url !== allowedOrigin ||
    !/^sb_publishable_[\w-]{15,}$/.test(key || "")
  )
    throw new Error(
      "Only the approved clinic project and a publishable key are allowed.",
    );
  return Object.freeze({ url, key });
}
function scopedFetch(config, transport) {
  if (
    config.url !== allowedOrigin ||
    !/^sb_publishable_[\w-]{15,}$/.test(config.key || "")
  )
    throw Error("Unapproved project");
  return (input, init) => {
    const target = new URL(input instanceof Request ? input.url : input);
    if (target.origin !== allowedOrigin || target.username || target.password)
      throw Error("Unapproved endpoint");
    return transport(input, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
  };
}
export async function authReady(config, transport = fetch) {
  if (!config) return false;
  try {
    const r = await scopedFetch(config, transport)(
      allowedOrigin + "/auth/v1/settings",
      {
        headers: { apikey: config.key },
      },
    );
    if (!r.ok) return false;
    const settings = await r.json();
    return (
      settings.disable_signup === true &&
      settings.external?.email === true &&
      settings.external?.anonymous !== true &&
      settings.external?.anonymous_users === false &&
      settings.mailer_autoconfirm === false &&
      settings.external?.anonymous_sign_ins !== true
    );
  } catch {
    return false;
  }
}

export function provider(config, transport = fetch) {
  if (!config) return null;
  const request = scopedFetch(config, transport);
  return async (email, password, restore) => {
    if (!(await authReady(config, transport)))
      throw Error("Clinic Auth prerequisites unavailable");
    const db = createClient(allowedOrigin, config.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: request },
    });
    const { auth } = db;
    let directOwner =
      restore?.factorId === "owner_password" && !restore.pending;
    let verifiedFactor =
      restore && !restore.pending && !directOwner ? restore.factorId : null;
    let pendingFactor = restore?.enrolling ? restore.factorId : null;
    const login = restore
      ? await auth.setSession(restore.session)
      : await auth.signInWithPassword({ email, password });
    if (restore && login.data.user?.id !== restore.userId)
      throw Error("Wrong binding");
    if (login.error || !login.data.session) {
      if (login.error?.status >= 500 || login.error?.status === 0)
        throw Error("Auth unavailable");
      return null;
    }
    return {
      async tokens() {
        const { data, error } = await auth.getSession();
        if (error || !data.session) throw Error("Expired");
        return data.session;
      },
      async user() {
        const { data, error } = await auth.getUser();
        if (error || !data.user) return null;
        if (
          verifiedFactor &&
          !data.user.factors?.some(
            (f) =>
              f.id === verifiedFactor &&
              f.status === "verified" &&
              f.factor_type === "totp",
          )
        )
          return null;
        return data.user;
      },
      async operation(location, op, x = {}) {
        if (!verifiedFactor && !directOwner) throw Error("Unauthorized");
        const { data, error } = await db.rpc("clinic_action", {
          location,
          op,
          x,
        });
        if (error) throw error;
        return data;
      },
      async grants() {
        if (!verifiedFactor && !directOwner) return [];
        const { data, error } = await db
          .from("branch_access")
          .select("role_code,branches!inner(code)");
        if (error) throw Error("Membership check unavailable");
        return data.map((r) => ({
          branch: r.branches.code,
          role: r.role_code,
        }));
      },
      async begin(approval = "") {
        const { data: gate, error } = await db.rpc("clinic_begin_login", {
          approval: approval || null,
        });
        if (error) throw Error("Approval check unavailable");
        if (!gate) return null;
        if (gate === "owner_password") {
          directOwner = true;
          return { mode: gate };
        }
        const factors = await auth.mfa.listFactors();
        if (factors.error) throw factors.error;
        if (gate !== "enroll")
          return factors.data.totp.some(
            (f) => f.id === gate && f.status === "verified",
          )
            ? { factorId: gate }
            : null;
        if (factors.data.all.some((f) => f.status === "verified")) return null;
        const enrolled = await auth.mfa.enroll({
          factorType: "totp",
          issuer: "Noori Clinic",
        });
        if (enrolled.error) throw enrolled.error;
        pendingFactor = enrolled.data.id;
        return {
          factorId: pendingFactor,
          enrollment: {
            qr: enrolled.data.totp.qr_code,
            secret: enrolled.data.totp.secret,
          },
        };
      },
      async verify(factorId, code) {
        const result = await auth.mfa.challengeAndVerify({ factorId, code });
        if (result.error || !(await this.assured())) return false;
        if (pendingFactor) {
          if (pendingFactor !== factorId) throw Error("Factor mismatch");
          pendingFactor = null;
          const { data, error } = await db.rpc("clinic_finish_login", {
            factor: factorId,
          });
          if (error || data !== true)
            throw Error("Supervised activation rejected");
        }
        verifiedFactor = factorId;
        return true;
      },
      async assured() {
        const { data, error } = await auth.mfa.getAuthenticatorAssuranceLevel();
        if (directOwner)
          return (
            !error &&
            data.currentLevel === "aal1" &&
            data.currentAuthenticationMethods?.some(
              (m) => m.method === "password",
            )
          );
        return (
          !error && data.currentLevel === "aal2" && data.nextLevel === "aal2"
        );
      },
      async close() {
        try {
          if (pendingFactor) {
            const list = await auth.mfa.listFactors();
            if (
              list.data?.all.some(
                (f) => f.id === pendingFactor && f.status === "unverified",
              )
            ) {
              await auth.mfa.unenroll({ factorId: pendingFactor });
            }
          }
        } finally {
          const { error } = await auth.signOut({ scope: "local" });
          if (error) throw Error("Remote sign-out not confirmed");
        }
      },
    };
  };
}
