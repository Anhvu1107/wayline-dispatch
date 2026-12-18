import type { DatabaseSync } from "node:sqlite";

// Existing single-team databases move to workspace 0 without rewriting snapshots.
export function initHistory(db: DatabaseSync, key: string) {
  if (!/^[a-z]+$/.test(key)) throw Error("Invalid table prefix.");
  const history = key + "_history",
    receipts = key + "_receipts";
  db.exec(
    "PRAGMA busy_timeout=3000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE",
  );
  try {
    const cols = db.prepare("PRAGMA table_info(" + history + ")").all();
    const legacy =
      cols.length > 0 && !cols.some((col) => col.name === "workspace");
    if (legacy) {
      db.exec(`ALTER TABLE ${history} RENAME TO old_history;
               ALTER TABLE ${receipts} RENAME TO old_receipts;`);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS ${history} (
      workspace INTEGER NOT NULL,
      version INTEGER NOT NULL,
      operation TEXT NOT NULL,
      snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
      recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(workspace,version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ${receipts} (
      request_key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
      workspace INTEGER NOT NULL, version INTEGER NOT NULL,
      UNIQUE(workspace,version),
      FOREIGN KEY(workspace,version) REFERENCES ${history}(workspace,version)
    ) STRICT;`);
    if (legacy) {
      db.exec(`INSERT INTO ${history} SELECT 0,version,operation,snapshot,recorded_at FROM old_history;
               INSERT INTO ${receipts} SELECT request_key,fingerprint,0,version FROM old_receipts;
               DROP TABLE old_receipts; DROP TABLE old_history;`);
    }
    db.exec("COMMIT");
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
  }
}
