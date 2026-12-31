# Branch authorization implemented in Phase 3

| Branch code | Display name | Time zone |
| --- | --- | --- |
| surjani | Surjani Town Branch | Asia/Karachi |
| liaquatabad | Liaquatabad Town Branch | Asia/Karachi |

All five tables have RLS. Anonymous access and direct application writes are revoked. The server uses an individual user's JWT with the dedicated publishable key. A privileged database operator controls grants. No application role can change its own permissions. The two public login functions use invoker security. Private helpers have a fixed empty search path, explicitly qualified objects and narrow execution grants.

| Table | Authorized reads |
| --- | --- |
| branches | Active branches assigned to this identity |
| roles | Roles this identity actually holds |
| staff_profiles | The caller's own ID, state and creation time only |
| staff_branch_roles | Current, non-revoked assignments for the caller |
| audit_events | Events in branches where the caller is an owner |

The private grant lookup requires an eligible confirmed user, an active profile, a matching live Auth session, a verified approved TOTP factor, an AAL2 token and session, a current grant and an active branch. An eight-hour session-age ceiling and staff-level revocation cutoff apply. User and application metadata are not accepted as authorization. Multiple memberships require separate explicit grants. A grant at one branch never confers a role at another branch. No sharing exception exists.

Audit triggers record membership changes, enrollment transitions, suspension, session cutoffs and branch updates. The app cannot insert, update or delete audit rows. A database administrator retains privileged access and the source column can identify a shared SQL role. Before real staff use add individual operator attribution, failed-login and recovery event capture, an external tamper-resistant audit destination and retention controls.

No patient records, invoices, prescriptions or other operational tables exist. Future branch-scoped tables require their own RLS policies for every read and write, including new-row and changed-row checks, branch-consistent foreign keys, review of reporting paths and explicit field access. Do not infer their security from this staff-only test suite.

[Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Auth session checks](https://supabase.com/docs/guides/auth/sessions)
