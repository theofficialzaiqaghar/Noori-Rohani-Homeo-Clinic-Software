import { branches, roles } from "../common.js";

export function eligible(user) {
  return Boolean(user?.id && user.email_confirmed_at && !user.is_anonymous);
}
// Only use memberships returned by the database under this user's verified session and RLS.
export function access(user, rows) {
  if (!eligible(user) || !Array.isArray(rows)) return [];
  const seen = new Set();
  for (const grant of rows) {
    if (
      typeof grant?.branch !== "string" ||
      typeof grant.role !== "string" ||
      !Object.hasOwn(branches, grant.branch) ||
      !Object.hasOwn(roles, grant.role) ||
      seen.has(grant.branch)
    )
      return [];
    seen.add(grant.branch);
  }
  return rows.map(({ branch, role }) => ({ branch, role }));
}
