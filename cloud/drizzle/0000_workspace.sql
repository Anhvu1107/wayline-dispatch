CREATE TABLE workspaces (
  owner TEXT NOT NULL,
  project TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
  receipts TEXT NOT NULL CHECK(json_valid(receipts)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(owner, project)
) STRICT;
--> statement-breakpoint
CREATE TABLE grants (
  owner TEXT NOT NULL,
  project TEXT NOT NULL,
  member TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
  CHECK(member <> owner),
  PRIMARY KEY(owner,project,member)
) STRICT;
--> statement-breakpoint
CREATE TABLE write_budget (
  actor TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  hits INTEGER NOT NULL
) STRICT;
