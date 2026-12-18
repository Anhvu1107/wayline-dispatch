# Wayline on Cloudflare Workers

A last-mile route planner with an exact round-trip solver, interactive map and saved dispatch plans.

This directory contains the complete live UI, Worker and database migration. The Worker serves the client from the root and accepts commands only under `/api/routes`. One dedicated D1 database is bound as DB. No second checkout or shared service is required.

## Verify with Node.js 24

    npm ci
    npm run check
    npm run build
    npm test
    npm run test:browser

The browser test uses Playwright Core. Set CHROME_CHANNEL to chrome for a local Google Chrome installation. Tests create an ephemeral Miniflare D1 database and exercise the bundled Worker using test identities on loopback. They verify isolation, role changes, concurrent writes, retries, refresh and reset.

## Runtime and trust boundary

Use a Sites Worker project with its own DB binding and apply drizzle/0000_workspace.sql once. The build bundles the UI and server as dist/server/index.js. Hosting identifiers, credentials and persistent data are excluded from this repository.

Production relies on the Sites gateway for ChatGPT sign-in and trusted identity headers. Never expose the Worker directly with client-controlled identity headers. A different host must authenticate visitors and remove or replace these headers at the gateway first. Each user has a product-specific workspace ID. Team access is granted by the workspace owner and checked again during saves.

GET /api/health checks the database. GET /api/session reports the signed-in workspace ID or a null user. GET /api/routes loads the current state. The server validates mutations and checks the actor, origin and expected revision. Use sample data only.

Local Fastify sessions, accounts and SQLite files are separate from this deployment.
