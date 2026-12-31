# Dedicated project and account enrollment

Only [noori-clinic-management](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl) in Mumbai is in scope. The app pins ppnueidqvbpcuqvipcjl independently of environment variables and refuses redirects. The server configuration is in the ignored .env file. Only the new publishable key is needed. Do not add a secret key, password, or VITE_ credential. Do not put secrets in screenshots, issue trackers or chat.

## Dashboard checks before any test sign-in

1. Sign in to [Authentication → Sign In / Providers](https://supabase.com/dashboard/project/ppnueidqvbpcuqvipcjl/auth/providers). Verify the exact project reference above.
2. Under user signups turn **Allow new users to sign up** off. Keep anonymous sign-ins off, email sign-in on and email confirmation required. Save changes.
3. Under Authentication → Multi-Factor, enable enrollment and verification for authenticator apps (TOTP). Leave unrelated providers disabled. The public settings endpoint does not establish TOTP availability.
4. Restart the independent local server. Authentication is locked unless the settings endpoint confirms signup disabled, anonymous access disabled, email enabled and automatic email confirmation disabled. The server checks again before sending login credentials.
5. Verify the project contains no unexpected accounts before onboarding. Supabase Auth sign-up does not create an account binding or grant access by itself.

## Supervised initial enrollment (synthetic validation only)

These are operator procedures. No permanent accounts were provisioned in Phase 3.

1. A trusted project administrator creates an email-confirmed, synthetic test identity through Authentication → Users → Add user with a unique password. Do not send invitations to real addresses or share an administrator login. Record the assigned Auth UUID separately from credentials.
2. A designated supervisor independently verifies identity and the precise branch and role. A trusted database operator with a named, audited admin session issues one approval. Do not expose the private schema over PostgREST or give this privilege to the app. The routine requires a confirmed, eligible identity without a verified factor. For example, in the **dedicated clinic project only**, bind the synthetic account's actual UUID in place of the placeholder below.

```sql
select clinic_private.approve_first_login(
  '<synthetic-auth-user-uuid>'::uuid, 'surjani', 'doctor'
);
```

3. The supervisor enters the returned UUID directly in **First sign-in with a supervisor** at `/software_login_clinic/activate` and observes enrollment. The account holder enters their own credentials. Treat the code as confidential, including any database console result history. Only a digest is stored in account_security. No codes, QR secrets or passwords belong in audit logs. The code expires in ten minutes. Claiming it consumes it and ties activation to that Supabase session for at most five minutes.
4. Users scan the displayed QR privately and enter their six-digit code. Activation requires the matching verified TOTP factor created after the claim, the same live session, and AAL2. A canceled claim cannot be reused. Wait for the window to expire, review the factor list and investigate anything unexpected before reissuing. A verified but unbound factor requires administrator review and removal before a new first enrollment.
5. Check database membership and the branch overview. A normal return login must use the registered factor. Verify an unrelated branch is denied, then test suspension, global revocation and cleanup. No real account or patient identity is authorized at this stage.

## Limitations

The database controls admission to clinic data. It does not prevent Supabase Auth from creating an unrelated identity or enrolling a factor directly at the service level. Ordinary accounts require an approved factor, membership and a live AAL2 session. The two explicitly enabled owner identities can use a signed password login with active owner grants. The operator procedure requires trust in the named administrator. There is no grant editor or self-service recovery. A full hosted Auth exercise is still required.

[Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration) · [Authenticator MFA](https://supabase.com/docs/guides/auth/auth-mfa/totp)
