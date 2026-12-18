import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../src/server";
import { initial, report, apply } from "../src/domain";
import { example, rejected } from "./fixtures";
const url = "/api/routes";
test("bad payloads and failed business rules never advance history", async (t) => {
  const app = createApi();
  t.after(() => app.close());
  for (const [action, status] of [
    [{}, 400],
    [rejected, 422],
    [example, 200],
  ] as const) {
    const res = await app.inject({
      method: "POST",
      url,
      payload: { version: 0, action },
    });
    assert.equal(res.statusCode, status, res.body);
  }
  assert.equal((await app.inject(url + "/history")).json().length, 2);
});
test("two callers editing the same revision cannot both commit", async (t) => {
  const a = createApi();
  t.after(() => a.close());
  const send = () =>
    a.inject({ url, method: "POST", payload: { version: 0, action: example } });
  const replies = await Promise.all([send(), send()]);
  assert.deepEqual(replies.map((r) => r.statusCode).sort(), [200, 409]);
});
test("the accepted write survives reopening and agrees with the report", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "routes-"));
  const path = join(dir, "test.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = createApi(path);
  const res = await first.inject({
    method: "POST",
    url,
    payload: { version: 0, action: example },
  });
  await first.close();
  assert.equal(res.statusCode, 200);
  const next = createApi(path);
  try {
    const expected = apply(initial, example, 1);
    assert.deepEqual((await next.inject(url)).json(), {
      version: 1,
      state: expected,
    });
    assert.deepEqual((await next.inject(url + "/report")).json(), {
      version: 1,
      report: report(expected),
    });
  } finally {
    await next.close();
  }
});
