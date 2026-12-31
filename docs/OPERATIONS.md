# Clinic operations runbook

## Environment and security boundaries

The application only accepts SUPABASE_PROJECT_REF=ppnueidqvbpcuqvipcjl, SUPABASE_URL=https://ppnueidqvbpcuqvipcjl.supabase.co and a dedicated SUPABASE_PUBLISHABLE_KEY. Keep them in the server environment. No privileged Supabase key is required. The local setup uses PORT=5187 and APP_ORIGIN=http://127.0.0.1:5187. Keep credentials, MFA secrets, patient data, bearer tokens, cookies and SQL parameter values out of telemetry. Never prefix server secrets with VITE_. Use separate credentials for operations, backups and recovery.

The local preview binds only to loopback. It uses per-process session and rate-limit state. A restart invalidates local sessions. Keep the machine private and use synthetic records only. Before serving HTTPS, provision the following externally in a server secret manager.

| Name | Value |
| --- | --- |
| NODE_ENV | production |
| PORT | private local upstream port above 1023 |
| APP_ORIGIN | exact HTTPS origin, without a path or trailing slash |
| CLINIC_STORE_KEY | 32 random bytes as 64 lowercase hex characters for the PostgreSQL backend, separate from the wrapping key |
| CLINIC_REDIS_URL | only for the alternative Redis backend, private rediss:// connection with dedicated ACL, certificate verification and bounded network access |
| CLINIC_SESSION_KEY | 32 random bytes as 64 hexadecimal characters, same key for each worker |
| SUPABASE_PROJECT_REF, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY | the pinned clinic settings above |

The HTTPS startup path refuses missing shared storage. The Vercel deployment uses private PostgreSQL counters and encrypted server-side token storage. A standalone deployment can alternatively use TLS Redis. Session handles are random, hashed for lookup and replaced at MFA. The browser receives an HttpOnly, SameSite Strict, clinic-scoped cookie, marked Secure for HTTPS. The MFA challenge lasts up to five minutes with five attempts. Authorized use expires after 15 idle minutes or eight hours. A database session cutoff and the approved factor protect direct authenticated requests separately. The idle timeout is a portal control. Direct Auth service traffic has separate rate limits. Configure limits and monitoring with the provider.

For Redis deployments, use a private Redis namespace per environment. Permit only the keys and commands the drivers need, including atomic Lua operations with script loading and expiry. Require encryption, no public listener, and no key eviction that would defeat throttling. Rotate the wrapping key during a coordinated forced sign-out. Revoke affected Auth sessions and advance database cutoffs, retire old clinic session entries, update all workers and require reauthentication. Avoid clearing unrelated keys. Exercise concurrent verification, token refresh, sign-out, store unavailability and credential rotation against the target TLS service first. Treat failed remote sign-out as an incident and check Auth sessions. Remote cleanup in local mode is best effort.

## Hosting recommendation

Use an independent clinic hostname and isolated Node runtime behind a same-host reverse proxy. This app trusts only loopback proxy addresses for HTTPS. Block direct upstream access and strip incoming forwarded headers. Set Host to the configured clinic host, supply the real client address, require TLS, and preserve /software_login_clinic/ and descendant paths exactly. Forward the API and static assets to the same Express service. Requests outside that base should return 404. Disable caching for authenticated HTML and API responses, prevent sensitive logging, reject large requests at the edge, and retain CSP and no-store headers.

Do not route through the existing public application. A path alone cannot isolate scripts sharing one origin. The supplied launcher is a long-running server. Static hosting alone cannot provide the backend. The separate Vercel adapter below requires its own hosted checks.

## Independent Vercel project

Use only the software repository root with the Vite preset. Build with `npm run build`, serve `dist`, and include the Node function at `api/clinic.js`. Uploading the build directory alone omits the function. The root redirects to `/software_login_clinic/`. The clinic configuration maps static files, explicit React pages, and API requests separately.

Configure these variables in the intended Vercel environment before an approved rollout. Keep secrets server-only, out of source control and out of client builds.

- `APP_ORIGIN=https://noori-rohani-homeo-clinic-software.vercel.app` for the primary software URL. Use the exact corresponding HTTPS hostname in any separate test environment.
- `SUPABASE_PROJECT_REF=ppnueidqvbpcuqvipcjl` and `SUPABASE_URL=https://ppnueidqvbpcuqvipcjl.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY` from that project
- `CLINIC_STORE_KEY` as a separate 64-character lowercase hexadecimal server credential. Configure only its SHA-256 fingerprint in the single `clinic_runtime.credentials` row, hashing the UTF-8 hex string. Leave `CLINIC_REDIS_URL` unset for this backend.
- `CLINIC_SESSION_KEY` as a stable, random 64-character hexadecimal secret shared by the environment's workers

The Vercel handler accepts a single validated platform client IP from `x-vercel-forwarded-for` and checks the configured Host and request origin. It does not use the standalone server's port. When prerequisites fail the login stays disabled. Keep preview environments isolated from production credentials.

After separate deployment approval, check the redirect, direct navigation and refresh on the dashboard, all CSS, JS, font and image requests, and the status API using `X-Clinic-Request: 1`. Test account login, route protection, branch denials, logout, concurrent workers and rate limits with synthetic accounts. Shared keys must be identical across active workers. The database adapter authenticates server requests with a dedicated header. Keep request headers out of logs. It only accepts encrypted session records, opaque handle hashes and keyed rate-limit identifiers. It rejects expired records and cleans up expired rows in bounded batches on traffic. Exclude ephemeral runtime data during a restore and provision a new fingerprint before accepting traffic. Coordinate key rotation with session invalidation.

## Backups and restore rehearsal

1. Define approved retention, recovery point and recovery time objectives with the clinic. Restrict access to named operators. Verify backup availability in the dedicated project's [database backups](https://supabase.com/docs/guides/platform/backups). Do not assume a free plan includes the required retention.
2. Before collecting real data, schedule encrypted backups using supported Supabase tools. Follow [Supabase's database export and restore procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Capture roles, schema, data, RLS, functions, triggers, migration history and the private schema. Include Auth data and identities through supported backup facilities. Verify coverage of managed schemas separately. Receipts are stored inside PostgreSQL. Do not restore Redis tokens. Preserve application releases and provider configuration separately from encrypted keys.
3. Store encrypted copies off the application machine with restricted access, checksums and a deletion policy. Alert on failed backups. Do not keep database credentials or dumps in the source tree.
4. Rehearse restore in an approved isolated environment with outbound email disabled. Never repoint the clinic build or its allowlist at another project. Validate counts and foreign keys, reconcile expenses and reversals, check movement totals and receipt decoding, verify all policies, and exercise MFA and branch denials. Record actual recovery time and evidence.
5. During an incident pause writes and capture a safety backup first. Restore only after explicit operator authorization. Invalidate affected sessions, advance cutoffs, rotate compromised secrets, reconcile post-backup changes, and require renewed verification before restoring service. A live restore or a paid backup upgrade was not performed here.

## Device recovery and owner safety

Follow [the supervised recovery procedure](RECOVERY-AND-SESSIONS.md) for identity checks, documented independent approvals and containment. For a lost device, perform database suspension and cutoff before an independent project administrator uses Authentication → Users → the verified UUID → Remove MFA factors. Never use self-service password reset to bypass enrollment. Review grants and require a new supervised claim. Only a trusted project operator can handle access changes and recovery. The old shared-session section in the historical recovery document predates the integration described here.

## Before launch

Exercise the selected store with proxy IP validation and recovery under outages. Test inbox delivery with an approved synthetic address. Validate the clinical print format and all permissions with responsible clinicians. Review export handling, legal retention, independent audit retention, and user identity checks. Load-test realistic volumes. The portal currently loads a role-filtered branch snapshot and paginates in the browser. Large branches will need measured query budgets and server-side pagination. Do not use real patient information until these controls are accepted.
