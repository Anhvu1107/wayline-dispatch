# Wayline

A last-mile route planner with an exact round-trip solver, interactive map and saved dispatch plans.

[Explore Wayline](https://anhvu1107.github.io/wayline-dispatch/) · [Run locally](#run-locally) · [CI results](https://github.com/Anhvu1107/wayline-dispatch/actions/workflows/check.yml) · [Business rules](src/domain.ts) · [API tests](test/api.test.ts)

[![Interactive Wayline overview](docs/landing.png)](https://anhvu1107.github.io/wayline-dispatch/)

## Inside the workspace

![Wayline running with sample data](docs/preview.png)

## Prove the route is optimal

Move the first stop down, set departure to 23:59 and optimize. Export the itinerary. The last row must return to North terminal on the following day.

When running locally, select the primary action on the overview to open the application, then create an account with an email and password to get your own private workspace. Save a change, sign out, restart the server and sign in again. The same SQLite file retains your changes.

[Sign-in preview](docs/login.png) · [Workspace isolation tests](test/email.test.ts) · [Persistence check](test/restart.mjs)

## How it works

The Held–Karp solver caches the cheapest remaining tour by current stop and a bit mask. The state space grows exponentially, so the API accepts up to nine distinct deliveries. Distances include the return trip.

The map is a schematic. Distances are Euclidean, with no road, traffic or turn constraints. The run sheet retains the latest 20 plans.

### Engineering notes

The exact solver uses the remaining subset as a bit mask. The tests compare it to exhaustive enumeration on every nonempty subset of six stops. This covers 63 independent stop sets including a depot return.

The time model uses a constant 25 km/h and five minutes per delivery. Arrival times round up from cumulative travel time, avoiding a new rounding error on every leg. The map has no live traffic or street restrictions.

## Run locally

Use Node.js 24.2 or newer and npm. No external services or API keys are required.

```sh
git clone https://github.com/Anhvu1107/wayline-dispatch.git
cd wayline-dispatch
npm ci
npm run build
npm start
```

Open [localhost on port 4102](http://localhost:4102). Set `PORT` or `DB_PATH` to override the defaults. The local database is `routes.db`. For a disposable session use `DB_PATH=:memory:`.

## Manage access on the local server

Select **Create account**. Enter an email address and a unique passphrase of 15–128 characters. Registration signs you in as the administrator of a new workspace. Email is a local identifier. There is no verification email or password recovery. Use sample data.

Use **Team** to invite a Viewer, Editor or Admin by username. A teammate can select **I have an invitation** to activate a one-time code and then use **Team sign-in**. Members see only their own workspace. Sign in with an email for a personal account.

[Setup and HTTP headers](docs/ACCESS.md) · [Enforcement](src/access.ts) · [Access tests](test/access.test.ts) · [Load results](docs/LOAD.md)

<details>
<summary>Team management in the connected app</summary>

![Team and role controls](docs/team.png)

</details>

## Public overview

The root page runs an interactive example with sample data in English and Vietnamese. It makes no session or data requests. Open the workspace through the primary button or visit /app.html directly. Existing sessions resume there. Sign-in, registration and writes stay on the application server.

Run npm run build:overview to generate site-dist for static hosting. This build links to setup instructions and contains no sign-in form. After both builds, use npm run test:landing with CHROME_CHANNEL set to chrome to check layouts, language switching, sample calculations and navigation.

## Verify persistence

With Chrome installed and CHROME_CHANNEL set to chrome, run npm run test:restart after building. The test uses a disposable on-disk database, signs up in Chrome, commits a business action, signs out, stops the Node process and checks the complete saved snapshot from a fresh browser session after restarting. It leaves your application database untouched.

## Local API

The following routes describe the local Fastify server. Use an authenticated client for these examples. POST and PATCH requests require `X-Workspace: 1` and authenticated mutations require the session's `X-CSRF-Token`. Retry keys are scoped to the signed-in account. Only admins can read the history endpoint.


| Request | Result |
| --- | --- |
| GET `/api/routes` | Latest state and version |
| POST `/api/routes` | Check the supplied version, apply a command and persist the result |
| GET `/api/routes/report` | Computed actual and optimal distance per run |
| GET `/api/routes/history` | Latest 30 revisions, operation names and UTC timestamps |

Send the following JSON to `POST /api/routes` with `Content-Type: application/json` on a fresh database. Use the latest version from GET for later edits.

```json
{
  "version": 0,
  "action": {
    "type": "dispatch",
    "ids": [
      2,
      1,
      3
    ]
  }
}
```

[Fastify](src/server.ts) validates input with Zod. Each write acquires a SQLite writer lock before checking the version. Malformed commands return 400, stale writes return 409 and rejected business rules return 422. A failure leaves the current revision intact.

[React](src/App.tsx) shares the TypeScript rules with the server. The connected UI checks for changes every five seconds while visible. The standalone browser demo uses local storage and cannot provide SQLite transaction guarantees.

### Another scenario

POST /api/routes/optimize accepts the example below without the surrounding version or action fields. It returns the order, legs, distance and savings, leaving the dispatch history unchanged.

```json
{
  "ids": [
    1,
    2,
    3,
    4,
    5,
    6
  ],
  "departure": "23:59"
}
```

### Lost responses and concurrent edits

The [browser client](src/workspace.ts) attaches an `Idempotency-Key` to a write. The server stores a fingerprint of the parsed payload and its committed version in the same transaction as the state. If the HTTP response disappears, the client retries once with the original key and payload. A replay returns the **latest** state plus `Idempotency-Replayed: true` and the original `Committed-Version`. Reusing a key with a different command returns 409. A rejected operation consumes no key.

For a manual check, send the first POST twice with the same version and `Idempotency-Key: test-run-001`. Inspect `GET /api/routes/history` and verify that the command appears once. When sending a new edit, use a fresh key and the latest version.

## Verification

Run `npm run test:smoke` for the CI workload. The [benchmark guide](docs/LOAD.md) gives the exact commands, measured latencies and limits for the full and multi-account workloads.

```sh
npm test
npm run build
npx playwright-core install chromium
npm run test:browser
```

The tests exercise the domain rules, competing updates, rollback and reopening a file-backed database. The browser check starts a temporary server and exercises the built UI at 1360 and 390 pixels. The connected check deliberately drops a successful POST response and verifies a single replay. The demo check corrupts one storage entry, reloads, then verifies that recovery preserves unrelated browser data.

Run `npm run demo` to produce `demo-dist/` independently of the connected build in `dist/`. Set `TEST_DEMO=1` when running `npm run test:browser` against the standalone build. Use `npm run dev:demo` for development. On browsers with the Web Locks API, tabs serialize local writes. Other browsers rely on a best-effort revision check.

## Standalone scope

This local workspace uses synthetic data. Each revision stores a complete snapshot for recovery and inspection. Before a wider rollout, address backup and retention policies, recovery for lost passwords, TLS termination and the cost of growing snapshot history.
