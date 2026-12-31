# Fixed branch clinic

The clinic runs at `/software_login_clinic/`. The [latest migration](../supabase/migrations/20261230210210_fixed_branch_clinic.sql) is required with this server. Historical reports describe earlier schemas.

## Database

The migration validates both branch identities and locks the four obsolete tables before checking for data. It aborts if any contain records or have unexpected dependencies. Run the complete migration chain in order. Preserve historical migrations for replay. The two account tables were renamed in place, preserving their IDs, relationships, grants and RLS.

| Tables | Purpose |
| --- | --- |
| branches, roles, branch_access, account_security | Two permanent locations, sign-in state and per-account authorizations |
| patients, visits, visit_versions, prescriptions | Branch-specific patients, doctor-authored clinical history and print records |
| expenses, preferences, receipts | Expense entries, reversals, options and image attachments |
| inventory, movements | Branch-specific batches and transactional stock history |
| audit_events, activity_log | Security and operational audit history |

Authenticated requests use the clinic_action RPC. Its private implementation verifies the current session and membership and permits only retained operations. Workspace responses contain the current account and labels for referenced record authors. No user directory is returned. Existing roles still restrict clinical, expense and inventory operations. A database trigger refuses branch inserts, updates, deletes and truncation.

## Verification

- Run `npm run test:all` to build the clinic, replay migrations in an isolated database, exercise the API and run Chrome with synthetic fixtures.
- [Transactional SQL checks](../supabase/tests/branch_security.sql) cover account binding, access denials, live session checks, removed commands and branch isolation. The script rolls back.
- The browser suites check sign-in, retired links, branch selection, patient details, checkups, prescriptions, printing, expenses, stock, reports and CSV. They use synthetic accounts.
- The hosted project has 15 RLS-protected tables. Anonymous reads and direct authenticated writes are denied. No application deployment was performed.

See [operations](OPERATIONS.md) for hosting, recovery, backup and launch checks.