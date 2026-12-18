import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/server.ts";
import { sign, headers, password, type App } from "./client.ts";
import { example } from "./fixtures.ts";
const resource = "/api/routes",
  members = "/api/admin/members",
  events = "/api/admin/events";
const cmd = { version: 0, action: example };
type Headers = Record<string, string>;
function post(app: App, url: string, headers: Headers, payload: object) {
  return app.inject({ url, headers, payload, method: "POST" });
}
function patch(app: App, id: number, headers: Headers, payload: object) {
  return app.inject({
    url: members + "/" + id,
    headers,
    payload,
    method: "PATCH",
  });
}
function read(app: App, url: string, headers: Headers = {}) {
  return app.inject({ url, headers });
}
test("closed by default, including reports, revisions and app-specific routes", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  for (const url of [
    resource,
    resource + "/report",
    resource + "/history",
    members,
    events,
  ]) {
    assert.equal((await read(app, url)).statusCode, 401, url);
  }
  assert.equal(
    (await post(app, resource + "/optimize", headers, {})).statusCode,
    401,
  );
  assert.equal((await post(app, resource, headers, cmd)).statusCode, 401);
  const state = await read(app, "/api/auth/session");
  assert.deepEqual(state.json(), { user: null, setupRequired: true });
  assert.equal(state.headers["cache-control"], "no-store");
  const body = { username: "admin", code: app.setupKey, password };
  assert.equal(
    (await post(app, "/api/auth/activate", {}, body)).statusCode,
    403,
  );
  assert.equal(
    (
      await post(
        app,
        "/api/auth/activate",
        { ...headers, origin: "https://example.invalid" },
        body,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await post(app, "/api/auth/activate", headers, {
        ...body,
        password: "short",
      })
    ).statusCode,
    400,
  );
  const attempts = await Promise.all(
    [1, 2].map(() => post(app, "/api/auth/activate", headers, body)),
  );
  assert.deepEqual(attempts.map((r) => r.statusCode).sort(), [200, 401]);
  const res = attempts.find((r) => r.statusCode === 200)!;
  const cookie = String(res.headers["set-cookie"]);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/api/);
  assert.deepEqual(Object.keys(res.json().user).sort(), [
    "id",
    "role",
    "username",
  ]);
  assert.equal(
    (
      await post(
        app,
        resource,
        { ...headers, cookie: cookie.split(";")[0] },
        cmd,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await read(app, resource, { cookie: cookie.split(";")[0] })).json()
      .version,
    0,
  );
});
test("one-time invitation, viewer limits, role changes, disable and actor-scoped receipts", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  const admin = await sign(app);
  assert.equal(
    (await patch(app, 1, admin, { disabled: true })).statusCode,
    409,
  );
  assert.equal(
    (await patch(app, 1, admin, { role: "viewer" })).statusCode,
    409,
  );
  assert.equal(
    (await post(app, members, admin, { username: "casey", role: "owner" }))
      .statusCode,
    400,
  );
  const invite = await post(app, members, admin, {
    username: "Casey",
    role: "viewer",
  });
  assert.equal(invite.statusCode, 201);
  assert.equal(
    (await post(app, members, admin, { username: "casey", role: "admin" }))
      .statusCode,
    409,
  );
  const code = (await patch(app, 2, admin, { reissue: true })).json().code;
  assert.equal(
    (
      await post(app, "/api/auth/activate", headers, {
        ...invite.json(),
        password,
      })
    ).statusCode,
    401,
  );
  const viewer = await sign(app, "casey", code);
  assert.equal((await read(app, resource + "/report", viewer)).statusCode, 200);
  for (const url of [members, events, resource + "/history"])
    assert.equal((await read(app, url, viewer)).statusCode, 403);
  assert.equal(
    (await post(app, resource, { ...viewer, "x-role": "admin" }, cmd))
      .statusCode,
    403,
  );
  assert.equal(
    (await patch(app, 2, viewer, { role: "admin" })).statusCode,
    403,
  );
  assert.equal(
    (await patch(app, 2, admin, { role: "editor" })).statusCode,
    200,
  );
  assert.equal((await read(app, resource, viewer)).statusCode, 401);
  const editor = await sign(app, "casey", null);
  assert.equal(
    (await post(app, members, editor, { username: "andy", role: "admin" }))
      .statusCode,
    403,
  );
  const key = { "idempotency-key": "shared-key-1" };
  assert.equal(
    (await post(app, resource, { ...editor, ...key }, cmd)).statusCode,
    200,
  );
  assert.equal(
    (await post(app, resource, { ...editor, ...key }, cmd)).headers[
      "idempotency-replayed"
    ],
    "true",
  );
  assert.equal(
    (await post(app, resource, { ...admin, ...key }, cmd)).statusCode,
    409,
  );
  assert.equal(
    (await patch(app, 2, admin, { disabled: true })).statusCode,
    200,
  );
  assert.equal((await read(app, resource, editor)).statusCode, 401);
  assert.equal(
    (
      await post(app, "/api/auth/login", headers, {
        username: "casey",
        password,
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (await patch(app, 2, admin, { disabled: false })).statusCode,
    200,
  );
  assert.equal((await read(app, resource, editor)).statusCode, 401);
  const log = await read(app, events, admin);
  const list = await read(app, members, admin);
  assert.deepEqual(
    log
      .json()
      .filter((r: { target: string }) => r.target === "v1")
      .map((r: { actor: string }) => r.actor),
    ["casey"],
  );
  for (const secret of [
    password,
    code,
    admin.cookie.split("=")[1],
    admin["x-csrf-token"],
    "scrypt-v1",
  ])
    assert.ok(!(log.body + list.body).includes(secret));
});
test("password rotation invalidates every session and logout prevents reuse", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  const a = await sign(app),
    b = await sign(app, "admin", null);
  assert.notEqual(a.cookie, b.cookie);
  const next = password + "2";
  assert.equal(
    (
      await post(app, "/api/auth/password", a, {
        current: "wrong",
        password: next,
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await post(app, "/api/auth/password", a, {
        current: password,
        password: next,
      })
    ).statusCode,
    200,
  );
  for (const session of [a, b])
    assert.equal((await read(app, resource, session)).statusCode, 401);
  const bad = await post(app, "/api/auth/login", headers, {
    username: "admin",
    password,
  });
  const unknown = await post(app, "/api/auth/login", headers, {
    username: "nobody",
    password,
  });
  assert.equal(bad.statusCode, 401);
  assert.equal(unknown.body, bad.body);
  const c = await sign(app, "admin", null, next);
  assert.equal((await post(app, "/api/auth/logout", c, {})).statusCode, 200);
  assert.equal((await read(app, resource, c)).statusCode, 401);
});
test("expiry and admin bootstrap survive restart without persisting bearer secrets", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "session-"));
  const file = join(dir, "test.db");
  const first = createApi(file);
  const stale = first.setupKey;
  await first.close();
  const app = createApi(file);
  const db = new DatabaseSync(file);
  t.after(async () => {
    db.close();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.notEqual(app.setupKey, stale);
  assert.equal(
    (
      await post(app, "/api/auth/activate", headers, {
        username: "admin",
        password,
        code: stale,
      })
    ).statusCode,
    401,
  );
  const a = await sign(app);
  const row = db.prepare("SELECT * FROM routes_users").get()!;
  assert.equal(row.invitation, null);
  assert.match(String(row.hash), /^scrypt-v1\$/);
  assert.ok(!String(row.hash).includes(password));
  assert.notEqual(
    db.prepare("SELECT fingerprint FROM routes_sessions").get()!.fingerprint,
    a.cookie.split("=")[1],
  );
  db.exec("UPDATE routes_sessions SET seen=0");
  assert.equal((await read(app, resource, a)).statusCode, 401);
  const b = await sign(app, "admin", null);
  db.exec("UPDATE routes_sessions SET expires=0");
  assert.equal((await read(app, resource, b)).statusCode, 401);
  const invite = (
    await post(app, members, await sign(app, "admin", null), {
      username: "casey",
      role: "editor",
    })
  ).json();
  db.exec("UPDATE routes_users SET valid_until=0");
  assert.equal(
    (await post(app, "/api/auth/activate", headers, { ...invite, password }))
      .statusCode,
    401,
  );
  const second = createApi(file);
  assert.equal(second.setupKey, undefined);
  await second.close();
});
test("attempt budget returns retry guidance without blocking another account", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  const attempt = () =>
    post(app, "/api/auth/activate", headers, {
      username: "unclaimed",
      password,
      code: "x".repeat(43),
    });
  for (let i = 0; i < 8; i++) assert.equal((await attempt()).statusCode, 401);
  const res = await attempt();
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["retry-after"], "60");
  await sign(app);
});

test("role changes invalidate pending codes and an admin cannot remove the last administrator", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  const admin = await sign(app);
  const invited = (
    await post(app, members, admin, { username: "blair", role: "viewer" })
  ).json();
  const updated = await patch(app, 2, admin, { role: "admin" });
  assert.equal(updated.statusCode, 200);
  assert.notEqual(updated.json().code, invited.code);
  assert.equal(
    (await post(app, "/api/auth/activate", headers, { ...invited, password }))
      .statusCode,
    401,
  );
  const blair = await sign(app, "blair", updated.json().code);
  // Both admins try demoting the other. One session must be revoked under the lock.
  const replies = await Promise.all([
    patch(app, 2, admin, { role: "viewer" }),
    patch(app, 1, blair, { role: "viewer" }),
  ]);
  assert.equal(replies.filter((r) => r.statusCode === 200).length, 1);
  const reads = await Promise.all([
    read(app, members, admin),
    read(app, members, blair),
  ]);
  assert.deepEqual(reads.map((r) => r.statusCode).sort(), [200, 401]);
  assert.equal(
    reads
      .find((r) => r.statusCode === 200)!
      .json()
      .filter((m: { role: string }) => m.role === "admin").length,
    1,
  );
});
test("HTTPS configuration pins the origin and session proofs cannot be interchanged", async (t) => {
  const before = process.env.APP_ORIGIN;
  const origin = "https://workspace.example";
  process.env.APP_ORIGIN = origin;
  t.after(() => {
    if (before === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = before;
  });
  const app = createApi();
  t.after(() => app.close());
  const res = await post(
    app,
    "/api/auth/activate",
    { ...headers, origin },
    { username: "admin", code: app.setupKey, password },
  );
  assert.equal(res.statusCode, 200);
  const cookie = String(res.headers["set-cookie"]);
  assert.match(cookie, /^__Secure-/);
  assert.match(cookie, /; Secure/);
  const session = await sign(app, "admin", null);
  assert.equal(
    (
      await post(
        app,
        resource,
        { ...session, origin: "https://elsewhere.example" },
        cmd,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await post(
        app,
        resource,
        { ...session, origin, "x-csrf-token": res.json().csrf },
        cmd,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await post(app, resource, { ...session, origin }, cmd)).statusCode,
    200,
  );
});
