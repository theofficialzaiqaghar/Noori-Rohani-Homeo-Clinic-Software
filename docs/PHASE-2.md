# Phase 2 verification report

## Deliverables

| Location | Contents |
| --- | --- |
| package.json, package-lock.json | Independently pinned runtime and development dependencies |
| .env.example, .gitignore | Blank configuration template and local artifact exclusions |
| index.html, vite.config.js, common.js | Private frontend entry, base path, two branches, role names and idle limit |
| public/noori.png | Local copy of the official gold emblem |
| src/Garden.jsx, src/style.css | Original responsive vector artwork, branding and locally bundled fonts |
| src/main.jsx | Login, help, password visibility, MFA setup and challenge, branch overview, access check, session monitoring and logout |
| server/start.js, server/app.js | Loopback launcher, protected API, security headers, input checks, request limits and server sessions |
| server/provider.js, server/access.js | Supabase Auth adapter, excluded project guard, verified factors and branch-scoped authorization |
| tests/ | Synthetic test fixture, API tests, offline SDK integration and Chrome automation |
| dist/, node_modules/, test-results/ | Generated local build, dependencies and five visual verification screenshots |
| docs/ | Supabase prerequisites, branch architecture and this report |

## Verified locally

Node 22.21.1 and npm 10.9.4. React 19.3.1, Vite 8.4.5, Express 5.3.0 and Supabase JavaScript 2.121.0. The isolated build completed. npm reported zero known dependency vulnerabilities at inspection. The development watcher returned HTTP 200 for the frontend and configured=false without credentials.

All 14 Node tests passed. Two exercise the installed Supabase SDK with simulated Auth responses, including new and existing TOTP, second-factor assurance and removal. Twelve cover server or configuration behavior including path isolation, unknown assets, unconfigured authentication, project validation, invalid input, origin protection, throttling, trusted membership, role changes, inactivity, hard timeout, session rotation, replay and sign-out.

The Chrome suite passed on 1440×900, 1366×768, 1024×768, 768×1024, 390×844 and 320×650. It checked horizontal fit, pending setup, enrollment cancellation, help dialog, password visibility, failed and successful MFA, protected deep links, refresh persistence, role changes across branches, direct access denial, cookie visibility, browser storage and logout. It blocked and checked for unexpected external page requests. The test-only provider is never imported by the runtime.

## Security and limits

A five-minute pre-authentication session permits up to five incorrect six-digit codes. Login is limited to eight attempts per IP per 15 minutes. Successful MFA replaces the pending session identifier. The browser receives an opaque HttpOnly, SameSite=Strict cookie scoped to the portal. The Secure flag is reserved for HTTPS. Local HTTP binds only to 127.0.0.1. No Supabase token is sent to the browser. Inactivity expires after 15 minutes, with an absolute limit of eight hours. A separate authorization check runs for protected requests. Signing out removes local access immediately and requests remote sign-out on a best-effort basis.

The application is deliberately locked without the new project's credentials. No hosted project, real accounts, remote Auth round trip, database, RLS policies, billing configuration or deployment were tested or changed. Hosted token refresh and revocation behavior remain unverified. In-memory sessions and request limits are for a single local process. Before deployment, review HTTPS, trusted proxy settings, shared session persistence, origin isolation, security logging, account recovery, enrollment controls and database permissions.

Only the independent directory was used for project writes. The public repository retained its prior branch and existing untracked PNG. No public application build, server launch, admin change, domain change or Vercel action was performed in Phase 2.
