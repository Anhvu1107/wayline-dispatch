import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { preview, visitor } from "./preview.mjs";
import actions from "./fixtures.ts";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const projects = JSON.parse(readFileSync("projects.json", "utf-8"));
let service;
const ids = {};
async function request(path, name, input, options = {}) {
  const { mf, origin } = service;
  const headers = {
    ...visitor(name),
    ...(input
      ? {
          origin,
          "x-workspace": "1",
          "x-actor": ids[name],
          "content-type": "application/json",
          "idempotency-key": randomUUID(),
        }
      : {}),
    ...options,
  };
  const r = await mf.dispatchFetch(origin + "/api/" + path, {
    headers,
    method: input ? "POST" : "GET",
    body: input ? JSON.stringify(input) : undefined,
  });
  const raw = await r.text();
  return { code: r.status, headers: r.headers, data: JSON.parse(raw) };
}
before(async () => {
  service = await preview();
  for (const name of ["alice", "bob", "cora"])
    ids[name] = (await request("session", name)).data.user.id;
});
after(async () => {
  await service?.mf.dispose();
});
test("health checks D1 and public session reveals no identity", async () => {
  assert.deepEqual((await request("health")).data, {
    ok: true,
    storage: "D1",
    product: "wayline-dispatch",
  });
  assert.deepEqual((await request("session")).data, { user: null });
  assert.equal(
    (await request("routes", undefined, null, visitor(null))).code,
    401,
  );
  assert.equal(
    (
      await request("routes", undefined, null, {
        "oai-authenticated-user-id": "alone",
      })
    ).code,
    401,
  );
});
for (const { key, slug } of projects) {
  test(
    slug + " validates, persists, deduplicates and isolates edits",
    async () => {
      const input = { version: 0, action: actions[key] };
      const receipt = { "idempotency-key": randomUUID() };
      assert.equal((await request(key)).code, 401);
      assert.equal(
        (await request(key, "alice", input, { "x-actor": ids.bob })).code,
        403,
      );
      assert.equal(
        (
          await request(key, "alice", input, {
            origin: "https://other.invalid",
          })
        ).code,
        403,
      );
      assert.equal(
        (await request(key, "alice", { ...input, role: "admin" })).code,
        400,
      );
      const first = await request(key, "alice", input, receipt);
      assert.equal(first.code, 200, JSON.stringify(first.data));
      const repeated = await request(key, "alice", input, receipt);
      assert.equal(repeated.headers.get("idempotency-replayed"), "true");
      assert.deepEqual(repeated.data, first.data);
      assert.equal((await request(key, "alice", input)).code, 409);
      assert.deepEqual((await request(key, "alice")).data, first.data);
      assert.equal((await request(key + "/report", "alice")).data.version, 1);
      assert.equal((await request(key + "/history", "alice")).data.length, 1);
      assert.equal((await request(key, "bob")).data.version, 0);
      const shared = key + "?workspace=" + ids.alice;
      assert.equal((await request(shared, "bob")).code, 403);
      const setRole = (role) =>
        request(key + "/members", "alice", { member: ids.bob, role });
      assert.equal((await setRole("viewer")).code, 200);
      assert.equal((await request(shared, "bob")).data.version, 1);
      assert.equal((await request(shared, "bob", input)).code, 403);
      assert.equal((await setRole("editor")).code, 200);
      assert.equal((await request(shared, "bob", input, receipt)).code, 409);
      assert.equal(
        (await request(key + "/members?workspace=" + ids.alice, "bob")).code,
        403,
      );
      assert.equal((await setRole("remove")).code, 200);
      assert.equal((await request(shared, "bob")).code, 403);
      const reset = await request(key + "/reset", "alice", { version: 1 });
      assert.equal(reset.code, 200);
      assert.deepEqual(
        reset.data.state,
        (await request(key, "bob")).data.state,
      );
    },
  );
}
test("one winner when D1 receives concurrent first writes", async () => {
  const answers = await Promise.all(
    Array.from({ length: 8 }, () =>
      request("routes", "cora", { version: 0, action: actions.routes }),
    ),
  );
  assert.equal(answers.filter((r) => r.code === 200).length, 1);
  assert.equal(answers.filter((r) => r.code === 409).length, 7);
  assert.equal((await request("routes/history", "cora")).data.length, 1);
});
test("only Wayline is served", async () => {
  assert.equal((await request("unrelated", "alice")).code, 404);
  assert.equal(projects.length, 1);
  assert.equal(
    projects[0].source,
    "https://github.com/Anhvu1107/wayline-dispatch",
  );
  assert.equal(
    (await request("routes/optimize", "bob", { ids: [2, 3, 1] })).code,
    200,
  );
});
test("a collaborator can save until the owner revokes their access", async () => {
  const member = ids.cora;
  const route = "routes?workspace=" + ids.bob;
  assert.equal(
    (await request("routes/members", "bob", { member, role: "editor" })).code,
    200,
  );
  const command = { version: 0, action: actions.routes };
  assert.equal((await request(route, "cora", command)).code, 200);
  assert.equal((await request("routes", "bob")).data.version, 1);
  assert.equal((await request("routes", "cora")).data.version, 1);
  assert.equal(
    (await request("routes/members", "bob", { member, role: "remove" })).code,
    200,
  );
  assert.equal(
    (await request(route, "cora", { ...command, version: 1 })).code,
    403,
  );
});
