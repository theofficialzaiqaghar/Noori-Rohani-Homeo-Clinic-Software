# Phase 3 security and database report

**Decision — keep the portal closed to staff.** The dedicated project exists and both migrations are applied. Database authorization tests passed. Hosted Auth registration remains open and the portal deliberately disables login. No production deployment or Phase 4 work was performed.

## 1. Project and boundaries

| Item | Verified state |
| --- | --- |
| Project | [noori-clinic-management](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl) |
| Reference | ppnueidqvbpcuqvipcjl |
| Organization | theofficialzaiqaghar's Org |
| Location | Mumbai, ap-south-1 |
| Cost | Supabase returned a zero monthly project price before creation. No paid upgrade was requested. This check covers provisioning, not future plan or usage changes. |
| Database | PostgreSQL 17.12, healthy at inspection |
| Isolation | New project with its own database, Auth users, Storage namespace and project keys. No buckets were created. |
| App | Independent clinic directory, local route /software_login_clinic/ |
| Scope | No connection to Jaanify, public website or Admin Panel changes, deployment, Vercel routing changes or operational modules |

[Provider](../server/provider.js) pins the exact project reference and HTTPS origin independently of environment variables. Foreign origins and redirects fail. The ignored local .env contains SUPABASE_PROJECT_REF, SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY for this new project. No privileged key, existing website credential or database password is required by the app. Keep local configuration out of source control. The local CLI has no linked remote target.

## 2. Applied database changes

1. [20261221221634 — access foundation](../supabase/migrations/20261221221634_clinic_access_foundation.sql) created branches, roles, staff_profiles, staff_branch_roles and audit_events. All five have RLS and restricted grants. It also created private authorization helpers, foreign keys, checks, indexes, audit triggers and the branch and role seeds.
2. [20261221221638 — supervised enrollment](../supabase/migrations/20261221221638_clinic_supervised_enrollment.sql) created operator approval and session-bound activation functions. Public login wrappers operate with caller privileges. The operator-only approval function is outside the public API.

The only persistent application data after testing was Surjani Town Branch and Liaquatabad Town Branch plus owner, doctor, receptionist and accountant role definitions. No staff permissions were issued permanently. There is no implicit sharing or global owner role. Each additional branch needs its own explicit grant. A branch owner can read its audit records. Staff can read only authorized branches, their own current assignments, their own limited profile and assigned role definitions. Direct client writes are denied. Privileged database operators remain trusted.

Both the access token and live database session must have AAL2. The session must belong to the confirmed eligible account, match its approved verified TOTP factor and be younger than eight hours and newer than the revocation cutoff. The staff profile and branch must be active and the grant current. Client metadata cannot supply permissions. See [branch policy details](BRANCH-DESIGN.md).

## 3. Application changes

- [Login and MFA](../server/provider.js) require supervisor approval for initial enrollment. A one-use code is stored as a digest and expires within ten minutes. A claim binds it to one session for at most five minutes. Activation checks a newly verified TOTP factor and the matching session. Returning staff need the approved factor. [Portal](../src/main.jsx) includes the masked supervisor input. Human supervision remains an operator responsibility.
- [API](../server/app.js) rechecks grants through the user's Supabase session. The rate limiter tracks failed login requests by normalized, hashed email and by IP. Eight failures in fifteen minutes block another attempt on the account. The IP safety cap is eighty login failures per fifteen minutes. MFA allows five attempts per challenge with a separate seventy-five failure cap per IP per five minutes. A general six hundred request per minute IP ceiling remains. Successful sign-ins do not consume the failure allowance. Heavy traffic or abuse can still affect a shared IP.
- [Shared session component](../server/shared-sessions.js) prepares encrypted, expiring records, conditional updates and refresh locking. The active local server still uses memory. [Recovery and session plan](RECOVERY-AND-SESSIONS.md) covers operator verification, suspension, cutoff, factor replacement and revocation. No recovery console, automated global revocation or live distributed store was installed.

## 4. Test evidence

| Execution | Result | What it establishes |
| --- | --- | --- |
| Independent Vite build | Passed | Clinic bundle builds independently. No public site build. |
| Node suite | 21 passed, 0 failed | Includes one database suite containing the 50 SQL assertions below. The counts should not be added. |
| [Local PostgreSQL tests](../tests/database.test.js) | 50 assertions passed in PGlite | Migrations applied to an isolated database with synthetic Auth fixtures. |
| [Hosted SQL tests](../supabase/tests/branch_security.sql) | Same 50 assertions passed inside a rolled-back transaction | Real hosted PostgreSQL roles, grants, RLS and functions. Auth records and JWT claims were simulated. No real Auth token was minted for this suite. |
| Hosted cleanup | Verified | Zero Auth users, sessions, MFA factors, staff profiles, assignments and audit events after rollback. Two branches and four roles remained. |
| Anonymous hosted REST | All three denied | Publishable key without a user token against staff_profiles, branches and audit_events returned HTTP 401 and database code 42501. Probes requested zero rows. |
| Supabase advisors | No security findings at check time | Three informational unused index notices for memberships_by_branch, memberships_by_role and audit_by_branch_time. Retain for now and review under meaningful workload. |
| [Portal API](../tests/security.test.js) and [SDK](../tests/provider.test.js) | Passed with simulated Auth | Includes cookie rotation, replay, logout, session limits, invalid requests, privilege changes, approval flow, project pinning and unsafe signup settings. |
| Shared-IP regression | Passed with simulated sign-ins | Twenty successful sign-ins and sign-outs from one address. After eight failures one account was limited while another account on that IP could sign in. |
| [Shared session tests](../tests/shared-sessions.test.js) | Three passed | Two clients over a simulated atomic store. Encryption, rotation, refresh contention, expiry and stale write rejection. No Redis network test. |
| [Headless Chrome](../tests/browser.js) | Passed across six viewport widths and interaction checks | Local locked screen, supervisor entry, MFA, help, role restrictions and logout using synthetic flows. |
| Local restart | HTTP 200, configured=false | Login disabled as intended while registration is open. |
| Hosted Auth settings | Action required | disable_signup=false, anonymous_users=false, email=true, mailer_autoconfirm=false. TOTP enrollment and verification switches still need dashboard confirmation. |

Database cases include anonymous denial on all five tables, restricted profile columns, cross-branch reads, branch-specific audit visibility, unauthorized writes and role changes, untrusted metadata, wrong, missing, reused or expired approvals, incorrect MFA level or factor, disabled branches, suspended staff, missing sessions and revocation cutoffs. No patient, prescription or financial table exists. These checks cannot establish security for future modules.

Reproduce offline from the independent clinic folder with npm run build, npm test and npm run test:ui. The SQL fixture is privileged test material, never a migration. Do not run it against a populated project. No real patient information, production accounts or production credentials were used.

## 5. Remaining Phase 3 validation and production conditions

1. A signed-in project administrator must open [Sign In / Providers](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl/auth/providers), turn off **Allow new users to sign up** and save. Keep anonymous sign-ins off, email enabled and confirmation required. In Authentication → Multi-Factor verify authenticator app enrollment and verification. Review unexpected accounts before proceeding. An Auth account alone cannot read clinic rows.
2. Restart the local portal and recheck its settings. With synthetic identities only, follow the [onboarding procedure](SUPABASE-SETUP.md). Verify real QR enrollment, wrong and correct code handling, session and factor matching after token refresh, returning login, permission removal, cross-branch REST access with issued tokens, logout and recovery. Confirm cleanup. These live checks are outstanding.
3. Before production integrate a shared session store and shared rate limits, test refresh and revocation races, validate proxy and HTTPS controls, review Auth throttling, rehearse recovery and ensure individual operator attribution and audit retention. The schema depends on Supabase Auth session and factor fields. Revalidate on service changes. See [production checklist](RECOVERY-AND-SESSIONS.md).
4. Keep all work within Phase 3 until separately approved. No Phase 4 functionality or deployment is authorized.
