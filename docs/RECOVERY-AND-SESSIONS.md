# Account recovery and session controls

## Operator plan for lost, replaced or compromised devices

This is a design for an authorized operator. No self-service reset endpoint, automatic global sign-out workflow or privileged API credential is installed. A password reset alone must never restore access. Validate this plan with synthetic accounts and a named second operator before real use.

1. Open a restricted incident record. Capture the account UUID, reporter, time, affected branch, operator identities and reason. Use a known directory contact or in-person verification. Never accept an email request, the old password or a screenshot as sole proof. Do not collect TOTP seeds, passwords, approval codes or session tokens.
2. Contain immediately. A trusted database operator locks the profile and, in one transaction, sets state to suspended, sets revoked_before to the database clock and clears approved_factor, approval_digest, approval_expires, enrollment_session and claimed_at. Verify the expected single identity changed. Preserve the membership history. An earlier token should now return no authorized rows on a fresh request. For ordinary forced sign-out without device loss, advancing the cutoff while retaining the approved factor is sufficient to block the older sessions at the database layer.
3. Invalidate all pending and active portal sessions for the identity. Use a supported Supabase Auth administrative sign-out or revocation mechanism for all devices. Confirm old refresh credentials fail. Do not edit internal Auth tables manually. Verify both barriers independently. Keep the account suspended and retry failed cleanup. Existing access tokens may live until expiry, so keep the database cutoff even after remote sign-out.
4. Two people should verify the identity, review the incident and approve restoration, including for owners. Require an independent approver for the person requesting recovery. Review unusual audit history and all active grants. Secure compromised email and reset the password through the trusted Auth channel when necessary. Remove the compromised factor through Auth administration after verification. Investigate any unexpected factors. Never transfer an existing QR code or enable a password-only exception.
5. Advance the cutoff again and return the profile to pending with clean enrollment fields only after containment. Check the exact branch and role. The current first-login procedure rejects multiple or revoked memberships and mismatched assignments. Leave those cases suspended until a separate reviewed recovery procedure can handle their history without broadening access. Never delete grant history just to pass the check.
6. Use [supervised enrollment](SUPABASE-SETUP.md) with a fresh one-time approval, a new session and a new factor. Verify AAL2, normal re-login, branch access and denial from old sessions. Confirm old device access is revoked. Log the approvers, timestamps, outcome and evidence without secrets. Notify the verified staff contact. Suspend again on any discrepancy.

If onboarding is interrupted, a claimed code cannot be reused. Allow its window to expire. Inspect verified and unverified factors with an authorized operator before retrying. Local cancellation makes a best-effort cleanup of the unverified factor. A verified but unbound factor requires a supervised investigation and cleanup.

## Current portal

The loopback server keeps per-login Supabase clients and sessions in process memory. The browser gets an opaque random cookie, HttpOnly and SameSite Strict, scoped to the clinic path. Secure is set on HTTPS. Pending sessions last up to five minutes. An authenticated session expires after fifteen idle minutes or eight hours total. The portal rotates the identifier at verification and rechecks identity, MFA and database grants for protected access. Local logout discards the handle and requests sign-out for that Auth session. Remote cleanup is best effort. Restart loses local state. Rate limits are per process.

RLS checks live Auth session age, cutoff and approved factor. Explicitly enabled password-only owners are limited to active owner memberships. Suspension clears this exception. The portal's idle timer applies to requests through the portal. It does not independently expire a directly held Supabase access token after fifteen idle minutes. No authorization design should rely on the browser hiding controls or on a cookie path as a same-origin security boundary.

## Prepared distributed session component

[Shared sessions](../server/shared-sessions.js) is a standalone component. The HTTPS launcher uses it with shared storage. The store interface includes a Redis-compatible adapter. It uses a random 32-byte handle, SHA-256 lookup, an encrypted token pair and user and factor bindings. AES-256-GCM binds the record to its lookup address. A separate server-only 32-byte encryption key is required. The stored payload excludes passwords, QR secrets and one-time codes.

Conditional writes and short exclusive locks serialize refresh and reject stale updates. A failed operation can require sign-in again. Pending and active records have separate expirations and the handle changes after MFA. Tests used an in-memory store with conditional writes. No networked Redis service or serverless runtime was exercised.

## Before production

- Provision a private TLS store with narrow permissions, bounded timeouts, expiry support and atomic operations. Use a secret manager for the wrapping key and store credentials. Define rotation, key identifiers and safe invalidation. Never expose them through Vite or the browser.
- Verify the integration with request handling, reconstruct a request-scoped Supabase client, coordinate refresh-token rotation, and recheck authorization on every request. Fail closed on store or Auth errors. Make pending-to-active rotation atomic with revocation. Add a per-user revocation mechanism for every worker and durable remote cleanup retries. Test concurrent requests, revocation during promotion, lock expiry, worker crashes and store outages.
- Verify shared rate limiting. Validate client addresses from the trusted hosting edge only. Test clinic NAT, IPv6, spoofed headers, provider throttling and distributed attempts. Address direct Auth endpoint traffic separately from the portal limits.
- Require HTTPS with strict host and origin validation, Secure cookies, no credential caching and protected logs. Review same-origin risks from unrelated pages before any routing decision. No hosting changes are authorized in this phase.
- Record failed sign-ins, operator approvals, factor replacement and revocation outcomes with individual attribution, restricted retention and independent audit storage. Rehearse recovery, including a lost owner device and emergency access oversight.

[Supabase session behavior](https://supabase.com/docs/guides/auth/sessions) · [TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp) · [Redis scripting](https://redis.io/docs/latest/develop/programmability/eval-intro/) · [Node cryptography](https://nodejs.org/api/crypto.html)
