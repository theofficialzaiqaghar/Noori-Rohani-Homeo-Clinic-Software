# Phase 3 closure review

22 December 2026 UTC · [noori-clinic-management](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl) · Mumbai · ppnueidqvbpcuqvipcjl

**Result** — Six verification steps passed. Email delivery was skipped at the owner's request. The technical recovery test passed without the old handset or a staff session. No production or Phase 4 changes were made. This report supersedes the earlier registration and recovery findings for the scope tested.

## Registration and anonymous access

The first uncached settings check and the dashboard agreed that public registration was off and anonymous sign-ins were on. The portal refused to authenticate. With the owner's approval, I disabled only anonymous sign-ins. The dashboard confirmed the save. Fresh settings reported disable_signup=true, anonymous_users=false, email enabled and mailer_autoconfirm=false. The actual portal readiness function returned true.

The project rejected a new email registration with HTTP 422 signup_disabled and an anonymous authentication attempt with HTTP 422 anonymous_provider_disabled. Neither returned a session or user. Manual identity linking was enabled in the dashboard. I left it unchanged. Review whether staff require that capability before launch.

## Email

Custom SMTP was off. The owner explicitly skipped inbox testing. No message was sent, and no mailbox was accessed. The fixture was preconfirmed by the test operator. The previous hosted verification checked confirmation enforcement and a seeded confirmation link. Delivery, message rendering, real inbox confirmation and recovery by email remain unverified. The [built-in mailer](https://supabase.com/docs/guides/auth/auth-smtp) limits recipient addresses to project team members.

## Portal and authorization

The test used a temporary loopback instance of the clinic's existing Express application and SDK provider on port 5197 under /software_login_clinic/. It used the real project, the existing readiness check, Auth-issued sessions, TOTP and hosted RLS. It did not use a simulated provider, deploy a server or modify the public site. The HTML entry page and HTTP API were exercised. The earlier browser tests used simulated Auth. This run used a software authenticator instead of a phone camera.

One synthetic email identity was seeded by operator SQL with an untrusted owner role in user metadata. The test later assigned only Surjani doctor access through the existing supervisor procedure. No privileged key was added to the app.

| Check | Result |
| --- | --- |
| Unassigned identity | Correct password could not open a clinic session. No protected database rows were visible. |
| Password alone on active staff account | All five protected tables returned zero rows. Direct role escalation returned HTTP 403 and PostgreSQL 42501. |
| Supervised initial sign-in | The one-use approval produced a QR and setup secret. A wrong code returned 401. A valid code passed the provider AAL2 checks and database activation. |
| Returning sign-in | A new password login prompted for the approved factor without offering a new enrollment. The correct code returned the sole Surjani doctor grant. |
| Session handling | The pending cookie was HttpOnly, SameSite Strict and scoped to the clinic path. Its ID rotated after MFA. Replay of pending and logged-out cookies failed. |

The six protected checks were session, activity, Surjani overview, Liaquatabad overview, Surjani access review and Liaquatabad access review. Requests without a session, during pending MFA, after a wrong code, with an obsolete cookie or after logout returned 401 on all six. The authenticated doctor received 200, 200, 200, 403, 403 and 403 respectively. The database checks covered branches, staff_profiles, roles, staff_branch_roles and audit_events only.

## Lost-phone recovery

The test first logged out and verified one approved TOTP factor, zero Auth sessions and zero refresh tokens. The old test authenticator secret was discarded. A database operator suspended the profile, cleared enrollment and factor bindings and advanced the revocation cutoff. The correct password then failed at the portal, all six protected checks returned 401 and another count confirmed zero sessions and refresh tokens.

An authenticated project administrator used Authentication → Users → Remove MFA factors for the one synthetic identity. Supabase confirmed removal. A fresh database read showed zero factors, sessions and refresh tokens. After the operator checked the existing assignment and returned the profile to pending, the correct password without fresh approval received 401. The account could not self-enroll.

A new supervisor approval permitted a fresh TOTP enrollment. A wrong code was refused and a valid code restored only Surjani doctor access. The replacement factor had a distinct identity and matched the database approval. A challenge for the deleted device ID returned mfa_factor_not_found. A separate returning login with the new device passed without showing another enrollment prompt, and logout invalidated access.

This verified loss of the staff authenticator while the password was known. The project administrator had their own dashboard session. A real two-person identity proofing process, recovery of a lost administrator account, simultaneous loss of the password and phone, and recovery of multi-branch accounts were outside this synthetic drill. The [recovery plan](RECOVERY-AND-SESSIONS.md) remains an operator procedure.

## Cleanup and final state

Before removal the final read showed no remaining sessions or refresh tokens. The cleanup matched the fixture's unique UUID, reserved address and synthetic marker. The post-cleanup read found zero test users, identities, factors, sessions, refresh tokens, one-time tokens, staff profiles, memberships and application audit records. The project retained two branches and four role definitions. Supabase-managed security and service logs were left intact. No patient, billing or prescription records were created.

The final settings check still showed both signup and anonymous sign-in disabled. The previous independent preview on port 5187 had cached its earlier locked state. It was restarted after checking its process, loopback binding and clinic bundle. The portal returned HTTP 200 and its status endpoint reported configured=true. No staff accounts were retained.

## Limits on closure

The owner waived inbox testing for this run. Actual delivery remains an open production check. The results cover the current portal and database resources only. Local sessions and counters are still in memory. Production shared-session integration, distributed rate limiting, operator audit and retention controls, and live hosting validation remain separate prerequisites. No deployment, public website, Admin Panel, Jaanify or Vercel changes were made. Phase 4 has not started.
