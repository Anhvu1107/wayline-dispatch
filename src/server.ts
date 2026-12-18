import Fastify from "fastify";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { schema, initial, apply, report, type State } from "./domain.ts";

const request = z.strictObject({
  version: z.int().nonnegative(),
  action: schema,
});
const resource = "/api/routes";

export function createApi(file = ":memory:") {
  const api = Fastify({ bodyLimit: 128 * 1024 });
  const db = new DatabaseSync(file);
  db.exec(`
 PRAGMA busy_timeout=3000;
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS routes_history (
 version INTEGER PRIMARY KEY,
 operation TEXT NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 ) STRICT;`);
  db.prepare(
    "INSERT OR IGNORE INTO routes_history VALUES(0,'seed',?,CURRENT_TIMESTAMP)",
  ).run(JSON.stringify(initial));
  const latest = db.prepare(
    "SELECT version,snapshot FROM routes_history ORDER BY version DESC LIMIT 1",
  );
  function read() {
    const row = latest.get()!;
    return {
      version: Number(row.version),
      state: JSON.parse(String(row.snapshot)) as State,
    };
  }
  api.addHook("onClose", async () => db.close());
  api.get(resource, async () => read());
  api.get(resource + "/report", async () => {
    const { version, state } = read();
    return { version, report: report(state) };
  });
  api.get(resource + "/history", async () =>
    db
      .prepare(
        "SELECT version,operation,recorded_at FROM routes_history ORDER BY version DESC LIMIT 30",
      )
      .all(),
  );
  api.post(resource, async (req, reply) => {
    const parsed = request.safeParse(req.body);
    if (!parsed.success)
      return reply.code(400).send({ message: parsed.error.issues[0].message });
    const { version, action } = parsed.data;
    // Acquire the writer lock before reading. No I/O or await inside the transaction.
    db.exec("BEGIN IMMEDIATE");
    try {
      const current = read();
      if (current.version !== version) {
        reply.code(409);
        return {
          message: "Newer changes loaded. Check your selection and retry.",
        };
      }
      let state: State;
      try {
        state = apply(current.state, action, version + 1);
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        reply.code(422);
        return { message: err.message };
      }
      db.prepare(
        "INSERT INTO routes_history(version,operation,snapshot) VALUES (?,?,?)",
      ).run(version + 1, action.type, JSON.stringify(state));
      db.exec("COMMIT");
      return { version: version + 1, state };
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
    }
  });
  return api;
}
