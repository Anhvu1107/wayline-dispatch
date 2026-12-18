# Local Fastify workspace access

## First run

1. Build the application and run npm start. Open the loopback address in the README. Choose **Create account**, enter an email and confirm a passphrase of 15–128 characters.
2. Registration creates a private workspace and a new signed-in session. Save a change, sign out and use the same email to reopen the workspace. Registration never joins another person’s team.
3. Open **Team → Members**. Choose a role and invite a second username. Deliver its one-time code privately. A lost or expired pending invitation can be renewed. Changing a pending member's role replaces the previous code.
4. Use a separate browser profile to open **I have an invitation**. Activate the second account. Compare the available actions. Disable the account from the admin profile, then refresh the second profile. It should ask for sign-in. Enabling the account again requires a fresh login.
5. Inspect **Team → Activity**. Business events include the actor, operation, UTC time and committed version. The UI lists the most recent 100 entries. The table remains local and requires a retention policy for long-term use.

Invited users sign in with **Team sign-in** and their username. The optional SHOW_SETUP_CODE=1 flag exposes the original setup flow for a legacy workspace on the local terminal. This code is never needed to register an email address.

## Access matrix

Each email account owns an independent workspace. Invited teammates belong to the workspace of their inviter. Access applies to the whole workspace. Anyone with read access can see its entire current snapshot, including data that appears in the UI only after filtering.

| Capability | Viewer | Editor | Admin |
| --- | :---: | :---: | :---: |
| Read current state, reports and previews | Yes | Yes | Yes |
| Change own password and sign out | Yes | Yes | Yes |
| Submit business commands | — | Yes | Yes |
| Read revision history and account activity | — | — | Yes |
| Invite, change roles and disable other accounts | — | — | Yes |

[Fastify's access hook](../src/access.ts) checks the registered route and the active session. A writer rechecks authorization under the SQLite writer lock. A role change or disable operation revokes all sessions for that member. Each admin can manage other members only. A competing demotion must see the first transaction's revocation. The [access tests](../test/access.test.ts) exercise both cases and verify that replay keys belong to a single actor.

## HTTP contract

POST /api/auth/register accepts exactly email and password. The server normalizes email addresses to lowercase, creates an isolated administrator account and a seeded history in a single transaction, then returns 201 and a fresh session. POST /api/auth/login accepts email and password for registered accounts. Invited team accounts use the username form below.

Use the same origin as the connected UI. Keep the session cookie in a cookie jar. Treat it and the returned CSRF value as credentials. Avoid pasting either into tickets, screenshots or command history.

- Send JSON and `X-Workspace: 1` on all POST and PATCH requests. When an Origin is present it must match the expected origin. Authenticated writes also need `X-CSRF-Token` equal to the current session's `csrf` value.
- `GET /api/auth/session` returns `user: null` and a setup flag when signed out. Signed-in responses include the public user and CSRF value.
- `POST /api/auth/activate` takes `username`, `code` and `password`. `POST /api/auth/login` takes `username` and `password`. Both issue a fresh HttpOnly session cookie. Usernames are lowercase, 3–32 characters, and start with a letter.
- `POST /api/auth/password` takes `current` and `password`. This invalidates every session for the account. `POST /api/auth/logout` with `{}` ends the current session.
- `GET /api/admin/members` lists members. `POST /api/admin/members` with `username` and `role` returns a private code once. Roles are `viewer`, `editor` and `admin`.
- `PATCH /api/admin/members/:id` takes exactly one of `role`, boolean `disabled` or `reissue: true`. `GET /api/admin/events` returns recent activity.
- Responses use 401 for missing or invalid sessions, 403 for a forbidden operation or invalid request proof, 409 for conflicting account changes and 429 with Retry-After for throttled attempts.

## Design and limits

- [Password storage](../src/identity.ts) uses asynchronous scrypt with a fresh 16-byte salt, N = 32,768, r = 8, p = 3, a versioned encoding and constant-time digest comparison. The parameters follow [OWASP's scrypt guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Unknown accounts still perform password derivation.
- The process admits at most three concurrent password operations. Fixed 60-second windows allow eight attempts per normalized name and 40 per client IP, including successful attempts. Restarting clears these limits. Multiple instances would need coordinated throttling and trusted proxy configuration.
- Random 32-byte session and invitation secrets are persisted only as SHA-256 fingerprints. Sessions have an eight-hour hard limit and a 30-minute inactivity timeout with one-minute timestamp granularity. Visible tabs poll for updates and keep the session active. Cookies are HttpOnly and SameSite=Strict, scoped to /api. The client keeps its CSRF proof in memory. See the OWASP guides to [sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) and [authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
- Use plain HTTP only on loopback. An optional `APP_ORIGIN` such as `https://workspace.example` enables Secure cookies and pins browser write requests to that HTTPS origin. It requires a separately configured TLS reverse proxy. Keep the database and terminal logs private. Cookies do not isolate ports, so run each instance on a trusted host.
- This is a local server. Email addresses are local identifiers. The server does not verify mailbox ownership, send password resets or provide MFA. Keep a second trusted admin account and protected backups. Losing all admin passwords requires operator intervention. Avoid real personal data.
