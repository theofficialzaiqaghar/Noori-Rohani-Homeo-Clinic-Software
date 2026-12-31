# Noori Roohani Homeo Clinic

Independent clinic application in E:\noori-clinic-management. Only project ppnueidqvbpcuqvipcjl (Mumbai) is accepted. The [local application](http://127.0.0.1:5187/software_login_clinic/) uses React, Vite, Express and Supabase. No website, CMS, domain, or deployment changes are required.

## Start locally

Use Node 22.21.1 or a compatible newer version and installed Chrome for UI tests. Dependencies are installed in this working copy. On a clean checkout use npm ci. Keep .env private and never use a VITE_ prefix for credentials. See [.env.example](.env.example).

```powershell
Set-Location -LiteralPath 'E:\noori-clinic-management'
npm run build
npm start
```

For watch builds use npm run dev instead of npm start. One process can listen on port 5187 at a time. Restart the backend after server or configuration changes. npm run test:all builds, runs Node tests and executes both browser suites with synthetic fixtures. npm audit --audit-level=high checks pinned dependencies. Tests do not require hosted credentials. Never load test fixtures into a populated database.

## Owner sign-in

The two explicitly approved accounts can sign in on the main portal with email and password. This is lower assurance. Use a unique private password and rotate it immediately on disclosure. The exception belongs to a confirmed Auth UUID with password_owner enabled by an operator and applies only to active owner memberships. A password login remains AAL1. The portal cannot enable this setting. An existing authenticator binding is preserved.

For immediate containment, suspend the profile and cut off sessions. Suspension clears the exception. Verify identity and use supervised enrollment to restore normal access. Changing the role alone does not erase the profile flag. Remove the exception before reassigning an owner identity.

## Account access

The two locations are permanent. Existing account permissions determine which branches appear in the selector. The clinic stores sign-in state in `account_security` and individual branch permissions in `branch_access`. Access management is outside the portal. The [activation page](http://127.0.0.1:5187/software_login_clinic/activate) is only for supervised setup of a preauthorized account. Anonymous sign-ins and public registration remain disabled.

## Supported workflows

| Area | Authorized operations |
| --- | --- |
| Overview and reports | Activity, date filters and authorized exports. Combined views require ownership of both locations. |
| Patients | Owners and receptionists register and edit records. Doctors can read patient histories. |
| Checkups and prescriptions | Doctors create visits and issue prescriptions. Only the author can amend a checkup. |
| Expenses | Owners and accountants record and reverse expenses and view attached receipts. |
| Inventory | Owners and accountants record stock movements. Doctors have read access. |

## Operating conventions

- Clinic dates follow Asia/Karachi. Enter mobile numbers as digits with an optional leading plus. Patient numbers are random. A normalized name and the final ten digits of the mobile number protect against accidental duplicate registration within one branch.
- Doctors enter their own observations and prescriptions. Each amendment preserves the previous version.
- Add expense categories or expense methods through Expenses. Attach JPEG or PNG receipts up to 5 MB before compression. Attachments are re-encoded and stored as bounded JPEG data in PostgreSQL. A new medicine batch starts at zero. Record purchases, usage or signed corrections with Move stock. Purchases do not create expenses automatically. Record the actual cash expense separately.
- Branch filters reflect live membership. The combined owner toggle combines explicitly owned branches. Quick actions and recent lists remain under the selected branch. CSV exports include all filtered rows. Print from a restricted device and store exports securely.
- The database records operations and security events independently of the portal.

## Technical references

- [Operations and verification](docs/DELIVERY.md)
- [Hosting, secrets, backups and recovery](docs/OPERATIONS.md)
- [Supervised enrollment](docs/SUPABASE-SETUP.md)
- [Recovery design and earlier session review](docs/RECOVERY-AND-SESSIONS.md)
- [Database migrations](supabase/migrations)

Earlier phase reports and migrations are historical snapshots. Use the current schema names for any operator work. The current implementation includes operational modules and optional shared sessions.
