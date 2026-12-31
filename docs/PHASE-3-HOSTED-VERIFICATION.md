# Phase 3 hosted authentication verification

**Decision — keep staff sign-in locked.** On 21 December 2026 UTC, repeated checks of the dedicated project returned disable_signup=false. Public registration was still enabled at the last check. An independent anonymous sign-in attempt was rejected. No Auth configuration changes, migrations, website edits, production deployment or Phase 4 work were performed during this verification.

Target was [noori-clinic-management](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl) in Mumbai, reference ppnueidqvbpcuqvipcjl. The hosted SDK and REST calls used the clinic publishable key and real user access tokens with the origin pinned. The portal's configuration check remained in place. Hosted API checks were conducted separately from the locked local portal.

## Verification matrix

| Requirement | Observation | Result |
| --- | --- | --- |
| Public signup disabled | The Auth settings endpoint repeatedly returned disable_signup=false, including fresh uncached requests. A deliberately weak signup for the existing synthetic address returned weak_password (422). No valid new public registration was attempted. | Failed configuration check |
| Anonymous access disabled | anonymous_users=false. A real anonymous sign-in request returned anonymous_provider_disabled without a session. | Passed |
| Email confirmation | Email enabled, mailer_autoconfirm=false. Unconfirmed password login returned email_not_confirmed. Hosted verification accepted a seeded test link once and rejected reuse with otp_expired. Password login succeeded after confirmation. | Confirmation enforcement passed. Email generation and delivery untested |
| TOTP enrollment | Missing approval denied, one approved claim accepted, replay denied. Auth returned a QR and factor secret. Incorrect code returned mfa_verification_failed. A valid time-based code established AAL2. | Hosted API passed |
| Password-only sessions | Both initial and returning AAL1 sessions saw zero rows in all five protected tables. Wrong-code and verified but unbound first sessions also saw zero rows. | Passed |
| Authorized branch | A bound Surjani doctor saw only Surjani, including after refresh. Direct owner escalation returned 403 and 42501. After revoking that membership and assigning Liaquatabad receptionist, the same AAL2 token saw only Liaquatabad. | Passed in both directions |
| Recovery and device replacement | Suspension removed all visibility and prevented login approval. A signed-in test user removed its factor. After sign-out and a fresh operator approval the new factor worked. The old code was rejected and the old factor returned mfa_factor_not_found. | Replacement tested. Lost-device admin process remains unverified |
| Session revocation | Two concurrent AAL2 sessions lost all row visibility after the database cutoff. Global logout invalidated both refresh tokens. Local logout later blocked access with the last token and prevented refresh. | Passed |

## Method and limits

- A single temporary account under example.invalid was seeded directly as an unconfirmed test fixture through operator SQL. The identity, confirmation data and operator approvals were synthetic. The first incomplete confirmation fixture was rejected with otp_expired. After adding the corresponding one-time token record for this test identity, the real Auth verification endpoint confirmed the address. No email was sent. This method does not validate template rendering, redirect configuration, delivery or ownership of a mailbox.
- Hosted Supabase issued the sessions and verified the authenticator codes. The test used a software TOTP generator in memory. No phone camera scan or browser-to-portal login was performed. The app's readiness guard stayed enabled.
- Database denial was verified by HTTP 200 with empty result arrays on branches, roles, staff_profiles, staff_branch_roles and audit_events. The test also verified rows were visible under authorized conditions. Role escalation was a denied direct PATCH. There are no patient or financial tables.
- The recovery rehearsal used an existing AAL2 session to remove the device under suspension. It did not test a lost-device reset without a current authenticator, independent human identity checks, password-reset email, or staff-wide administrative revocation from a separate operator account. Keep those paths restricted to supervised recovery. See the [operator plan](RECOVERY-AND-SESSIONS.md).
- The database cutoff blocks older sessions at the data layer. Global and local logout also produced refresh_token_not_found. The API tests do not establish that every service rejects all unexpired access tokens without a live session check.

## Cleanup evidence

The final readback found zero synthetic Auth users, identities, sessions, refresh tokens, one-time tokens, factors, profiles, memberships or synthetic application audit events for the fixture. Only test-specific records were removed. The two branches and four role definitions were preserved. Normal service security logs may remain under Supabase retention. No real accounts, patient records or production credentials were used.

## Open items

Recheck [Authentication → Sign In / Providers](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl/auth/providers) on this exact project. Turn off Allow new users to sign up and save. Verify disable_signup=true and a rejected signup before restarting the portal. A full hosted portal test, controlled test mailbox and supervised lost-device drill remain necessary for production sign-off. No authorization to deploy or begin Phase 4 follows from these results.

[Supabase general configuration](https://supabase.com/docs/guides/auth/general-configuration) · [Email confirmation links](https://supabase.com/docs/guides/auth/auth-email-templates) · [TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp) · [Session revocation](https://supabase.com/docs/guides/auth/signout)
