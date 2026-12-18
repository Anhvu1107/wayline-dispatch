import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApi } from "../src/server.ts";
import { example } from "./fixtures.ts";
const api = "/api/routes";
const email = "owner@example.test";
const other = "private@example.test";
const password = randomBytes(24).toString("hex");
type App = ReturnType<typeof createApi>;
const write = { "x-workspace": "1" };
function register(app: App, identity = email) {
  return app.inject({
    method: "POST",
    url: "/api/auth/register",
    headers: write,
    payload: { email: identity, password },
  });
}
function session(response: {
  headers: Record<string, unknown>;
  json: () => { csrf: string };
}) {
  return {
    ...write,
    cookie: String(response.headers["set-cookie"]).split(";")[0],
    "x-csrf-token": response.json().csrf,
  };
}
test("registration validates email and password and cannot accept client-selected privileges", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  const url = "/api/auth/register";
  for (const payload of [
    { email: "bad", password },
    { email, password: "short" },
    { email, password, role: "admin" },
    { email, password, workspace: 0 },
  ]) {
    assert.equal(
      (await app.inject({ method: "POST", url, headers: write, payload }))
        .statusCode,
      400,
    );
  }
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url,
        headers: { ...write, origin: "https://example.test" },
        payload: { email, password },
      })
    ).statusCode,
    403,
  );
  const pair = await Promise.all([
    register(app),
    register(app, " OWNER@EXAMPLE.TEST "),
  ]);
  assert.deepEqual(pair.map((r) => r.statusCode).sort(), [201, 409]);
  const account = pair.find((r) => r.statusCode === 201)!;
  assert.equal(account.json().user.username, email);
  assert.equal(account.json().user.role, "admin");
  assert.ok(!account.body.includes(password));
  assert.match(String(account.headers["set-cookie"]), /HttpOnly/);
  assert.match(String(account.headers["set-cookie"]), /SameSite=Strict/);
});
test("two registered owners have isolated revisions, team membership and audit logs", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  const a = await register(app),
    b = await register(app, other);
  const one = session(a),
    two = session(b);
  const payload = { version: 0, action: example };
  const before = await app.inject({ url: api, headers: two });
  assert.equal(
    (await app.inject({ method: "POST", url: api, headers: one, payload }))
      .statusCode,
    200,
  );
  assert.deepEqual(
    (
      await app.inject({
        url: api + "?workspace=" + a.json().user.id,
        headers: two,
      })
    ).json(),
    before.json(),
  );
  assert.equal(
    (await app.inject({ url: api + "/history", headers: two })).json().length,
    1,
  );
  for (const url of ["/api/admin/members", "/api/admin/events"]) {
    const r = await app.inject({ url, headers: two });
    assert.equal(r.statusCode, 200);
    assert.ok(r.body.includes(other));
    assert.ok(!r.body.includes(email));
  }
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: "/api/admin/members/" + a.json().user.id,
        headers: two,
        payload: { disabled: true },
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ method: "POST", url: api, headers: two, payload }))
      .statusCode,
    200,
  );
  assert.equal(
    (await app.inject({ url: api, headers: one })).json().version,
    1,
  );
  const invite = await app.inject({
    method: "POST",
    url: "/api/admin/members",
    headers: one,
    payload: { username: "newreader", role: "viewer" },
  });
  assert.equal(invite.statusCode, 201);
  const activated = await app.inject({
    method: "POST",
    url: "/api/auth/activate",
    headers: write,
    payload: { ...invite.json<{ username: string; code: string }>(), password },
  });
  const reader = session(activated);
  assert.equal(
    (await app.inject({ url: api, headers: reader })).json().version,
    1,
  );
  assert.equal(
    (await app.inject({ url: api, method: "POST", headers: reader, payload }))
      .statusCode,
    403,
  );
  assert.ok(
    !(
      await app.inject({ url: "/api/admin/members", headers: two })
    ).body.includes("newreader"),
  );
});
test("committed data survives logout, database close and a new sign-in", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "routes-test-"));
  const file = join(dir, "workspace.db");
  let app = createApi(file);
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const created = await register(app);
  const first = session(created);
  const saved = await app.inject({
    method: "POST",
    url: api,
    headers: first,
    payload: { version: 0, action: example },
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().version, 1);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/auth/logout",
        headers: first,
        payload: {},
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await app.inject({ url: api, headers: first })).statusCode,
    401,
  );
  await app.close();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db
      .prepare("SELECT hash,workspace FROM routes_users WHERE username=?")
      .get(email)!;
    assert.match(String(row.hash), /^scrypt-v1/);
    assert.ok(!String(row.hash).includes(password));
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM routes_sessions").get()!.n,
      0,
    );
    assert.deepEqual(
      JSON.parse(
        String(
          db
            .prepare(
              "SELECT snapshot FROM routes_history WHERE workspace=? AND version=1",
            )
            .get(row.workspace)!.snapshot,
        ),
      ),
      saved.json().state,
    );
  } finally {
    db.close();
  }
  app = createApi(file);
  const login = (value: string) =>
    app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: write,
      payload: { email: email.toUpperCase(), password: value },
    });
  assert.equal((await login("incorrect")).statusCode, 401);
  const again = await login(password);
  assert.equal(again.statusCode, 200);
  assert.notEqual(session(again).cookie, first.cookie);
  assert.deepEqual(
    (await app.inject({ url: api, headers: session(again) })).json(),
    saved.json(),
  );
});
