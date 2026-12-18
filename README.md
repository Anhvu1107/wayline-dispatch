# Wayline

A last-mile route planner with an exact round-trip solver, interactive map and saved dispatch plans.

[Open interactive demo](https://anhvu1107.github.io/wayline-dispatch/) · [CI results](https://github.com/Anhvu1107/wayline-dispatch/actions/workflows/check.yml) · [Business rules](src/domain.ts) · [API tests](test/api.test.ts)

![Wayline running with sample data](docs/preview.png)

## Try it

Toggle pins on the map, compare the original distance with **Optimize route** and save a run. Load a past run to edit it.

The GitHub Pages demo stores sample data in your browser. Use **Reset demo** to restore the starting state. Run the server below to try the API and SQLite persistence.

## How it works

The Held–Karp solver caches the cheapest remaining tour by current stop and a bit mask. The state space grows exponentially, so the API accepts up to nine distinct deliveries. Distances include the return trip.

The map is a schematic. Distances are Euclidean, with no road, traffic or turn constraints. The run sheet retains the latest 20 plans.

## Run locally

Use Node.js 24.2 or newer and npm. No external services or API keys are required.

```sh
git clone https://github.com/Anhvu1107/wayline-dispatch.git
cd wayline-dispatch
npm ci
npm run build
npm start
```

Open [localhost on port 3000](http://127.0.0.1:3000). Set `PORT` or `DB_PATH` to override the defaults. The local database is `routes.db`. For a disposable session use `DB_PATH=:memory:`.

## API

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

## Verification

```sh
npm test
npm run build
npx playwright-core install chromium
npm run test:browser
```

The tests exercise the domain rules, competing updates, rollback and reopening a file-backed database. The browser check starts a temporary server and exercises the built UI at 1360 and 390 pixels. Use `npm run dev:demo` to iterate on the standalone version.

## Scope

This is a local, single-workspace portfolio app with synthetic data. The API binds to loopback and has no user authentication. Each revision stores a whole snapshot for straightforward recovery and inspection. For a shared deployment, add identity and permissions, normalize growing collections and define a retention policy before exposing the service.

