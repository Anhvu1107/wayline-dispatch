// Reproducible, bounded, loopback-only integration benchmark.
// The server is our child process. No URL, database or credentials are accepted.
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { Agent, request } from "node:http";
import { tmpdir, cpus, platform, totalmem } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createApi } from "../src/server.ts";
import { initial, apply, report } from "../src/domain.ts";

const resource = "/api/routes";
const command = (version) => ({
  type: "dispatch",
  ids: version % 2 ? [2, 1, 3] : [3, 2, 1],
});
if (process.send) {
  const dir = mkdtempSync(join(tmpdir(), "workspace-load-"));
  const app = createApi(join(dir, "isolated.db"));
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    await app.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    if (process.connected) process.disconnect();
  }
  process.once("disconnect", close);
  process.once("message", close);
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    process.send({ port: app.server.address().port, code: app.setupKey });
  } catch (error) {
    await close();
    throw error;
  }
} else {
  const steady = process.argv.includes("--steady");
  const quick = process.argv.includes("--quick");
  const child = fork(fileURLToPath(import.meta.url), [], {
    env: { ...process.env, APP_ORIGIN: "" },
    execArgv: ["--import", "tsx"],
  });
  const agent = new Agent({ keepAlive: true, maxSockets: 128 });
  const exited = once(child, "exit");
  try {
    const [{ port, code }] = await Promise.race([
      once(child, "message"),
      exited.then(() => {
        throw Error("Service exited before startup");
      }),
    ]);
    const results = [];
    function http(path, session = {}, payload, key, method) {
      const body = payload && JSON.stringify(payload);
      return new Promise((resolve, reject) => {
        const req = request(
          {
            agent,
            hostname: "127.0.0.1",
            port,
            path,
            method: method ?? (body ? "POST" : "GET"),
            timeout: 10000,
            headers: {
              "x-workspace": "1",
              ...session,
              ...(body
                ? {
                    "content-type": "application/json",
                    "content-length": Buffer.byteLength(body),
                  }
                : {}),
              ...(key ? { "idempotency-key": key } : {}),
            },
          },
          (res) => {
            let raw = "";
            res.setEncoding("utf8");
            res
              .on("error", reject)
              .on("data", (s) => (raw += s))
              .on("end", () => {
                try {
                  resolve({
                    status: res.statusCode,
                    body: JSON.parse(raw),
                    cookie: res.headers["set-cookie"]?.[0].split(";")[0],
                  });
                } catch (e) {
                  reject(e);
                }
              });
          },
        );
        req
          .once("timeout", () => req.destroy(Error("Request timeout")))
          .on("error", reject);
        req.end(body);
      });
    }
    async function activate(username, code) {
      const response = await http(
        "/api/auth/activate",
        {},
        { username, code, password: randomBytes(24).toString("hex") },
      );
      assert.equal(response.status, 200);
      return { cookie: response.cookie, "x-csrf-token": response.body.csrf };
    }
    const admin = await activate("admin", code);
    async function create(role, suffix = "") {
      const result = await http("/api/admin/members", admin, {
        username: "bench_" + role + suffix,
        role,
      });
      assert.equal(result.status, 201);
      return activate(result.body.username, result.body.code);
    }
    const viewer = await create("viewer"),
      editor = await create("editor");
    const round = (n) => Math.round(n * 100) / 100;
    async function measure(scenario, concurrency, run) {
      const latencies = [],
        statuses = {};
      const hit = async (...args) => {
        const start = performance.now();
        const res = await http(...args);
        latencies.push(performance.now() - start);
        statuses[res.status] = (statuses[res.status] || 0) + 1;
        return res;
      };
      const start = performance.now();
      await run(hit);
      const ms = performance.now() - start;
      latencies.sort((a, b) => a - b);
      const quantile = (p) =>
        round(latencies[Math.ceil(latencies.length * p) - 1]);
      results.push({
        scenario,
        concurrency,
        requests: latencies.length,
        statuses,
        durationMs: round(ms),
        rps: round((latencies.length * 1000) / ms),
        p50Ms: quantile(0.5),
        p95Ms: quantile(0.95),
        p99Ms: quantile(0.99),
        maxMs: quantile(1),
      });
    }
    const batch = (n, run) =>
      Promise.all(Array.from({ length: n }, (_, j) => run(j)));
    function pool(n, c, run) {
      let i = 0;
      return batch(c, async () => {
        while (i < n) await run(i++);
      });
    }
    async function read(hit, j, session = viewer) {
      const response = await hit(resource + (j % 2 ? "/report" : ""), session);
      assert.equal(response.status, 200);
      assert.ok(Number.isInteger(response.body.version));
      assert.ok(j % 2 ? "report" in response.body : "state" in response.body);
    }
    let version = 0,
      expected = initial;
    async function verify() {
      const state = await http(resource, admin);
      assert.equal(state.status, 200);
      assert.deepEqual(
        state.body,
        JSON.parse(JSON.stringify({ version, state: expected })),
      );
      const metrics = await http(resource + "/report", admin);
      assert.deepEqual(
        metrics.body,
        JSON.parse(JSON.stringify({ version, report: report(expected) })),
      );
    }
    const warmup = quick ? 20 : 250;
    await pool(warmup, 10, (j) => read(http, j));
    // This separate profile uses distinct accounts and a fixed request pace.
    if (steady) {
      const clients = [viewer];
      for (let i = 1; i < 23; i++)
        clients.push(await create("viewer", String(i)));
      const members = await http("/api/admin/members", admin);
      const subject = members.body.find((m) => m.username === "bench_viewer");
      const adminPath = "/api/admin/members/" + subject.id;
      for (let window = 0; window < 3; window++) {
        if (window > 0) {
          const change = await http(
            adminPath,
            admin,
            { disabled: window === 1 },
            undefined,
            "PATCH",
          );
          assert.equal(change.status, 200);
          assert.equal((await http(resource, viewer)).status, 401);
        }
        await measure(
          ["active", "disabled", "re-enabled"][window],
          24,
          async (hit) => {
            const until = performance.now() + 10000;
            for (let tick = 0; performance.now() < until; tick++) {
              const reads = clients.map((s, i) =>
                window > 0 && i === 0
                  ? hit(resource, s).then((r) => assert.equal(r.status, 401))
                  : read(hit, i + tick, s),
              );
              if (tick % 8 === 0) {
                const action = command(version);
                const [result] = await Promise.all([
                  hit(
                    resource,
                    editor,
                    { version, action },
                    "paced-op-" + version,
                  ),
                  ...reads,
                ]);
                assert.equal(result.status, 200, result.body.message);
                expected = apply(expected, action, ++version);
                assert.equal(result.body.version, version);
              } else {
                await Promise.all([read(hit, tick, editor), ...reads]);
              }
              await new Promise((resolve) => setTimeout(resolve, 20));
            }
          },
        );
        await verify();
      }
    } else {
      for (const [c, n] of quick
        ? [[8, 80]]
        : [
            [16, 2000],
            [64, 5000],
            [128, 10000],
          ]) {
        await measure("read", c, (hit) => pool(n, c, (j) => read(hit, j)));
      }
      await measure("mixed", 10, async (hit) => {
        for (let i = 0; i < (quick ? 8 : 500); i++) {
          const action = command(version);
          const [res] = await Promise.all([
            hit(resource, editor, { version, action }, "mixed-op-" + i),
            batch(9, (j) => read(hit, i + j)),
          ]);
          assert.equal(res.status, 200, res.body.message);
          expected = apply(expected, action, ++version);
          assert.equal(res.body.version, version);
        }
      });
      await verify();
      await measure("access", 32, (hit) =>
        pool(quick ? 32 : 1000, 32, async (j) => {
          const res = await hit(resource, j % 2 ? viewer : {}, {
            version,
            action: command(version),
          });
          assert.equal(res.status, j % 2 ? 403 : 401);
        }),
      );
      await verify();
      await measure("contention", 16, async (hit) => {
        for (let i = 0; i < (quick ? 2 : 25); i++) {
          const action = command(version);
          const responses = await batch(16, (j) =>
            hit(
              resource,
              editor,
              { version, action },
              "contend-" + i + "-" + j,
            ),
          );
          assert.equal(responses.filter((r) => r.status === 200).length, 1);
          assert.equal(responses.filter((r) => r.status === 409).length, 15);
          expected = apply(expected, action, ++version);
          assert.equal(
            responses.find((r) => r.status === 200).body.version,
            version,
          );
        }
      });
      await verify();
    }
    const history = await http(resource + "/history", admin);
    assert.equal(history.body[0].version, version);
    const audit = await http("/api/admin/events", admin);
    assert.equal(audit.body[0].actor, "bench_editor");
    assert.equal(audit.body[0].target, "v" + version);
    console.log(
      JSON.stringify(
        {
          resource,
          profile: steady ? "steady" : quick ? "smoke" : "full",
          recordedAt: new Date().toISOString(),
          environment: {
            node: process.version,
            platform: platform(),
            cpu: cpus()[0].model.trim(),
            threads: cpus().length,
            memoryGiB: Math.round(totalmem() / 2 ** 30),
          },
          warmup,
          results,
          committed: version,
          verified: true,
        },
        null,
        2,
      ),
    );
  } finally {
    agent.destroy();
    if (child.connected) child.send("close");
    await exited;
  }
}
