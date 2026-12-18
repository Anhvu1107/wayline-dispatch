import { z } from "zod";
import { catalog } from "./catalog";
import type { Domain } from "../shared/contracts";

export type Env = { DB: D1Database };
type Role = "viewer" | "editor" | "admin";
type Key = keyof typeof catalog;
type Receipt = {
  actor: string;
  key: string;
  fingerprint: string;
  version: number;
  operation: string;
  at: string;
};
type Row = { version: number; snapshot: string; receipts: string };
const id = z.string().regex(/^[a-f0-9]{32}$/);
const encoder = new TextEncoder();
async function hash(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  Response.json(body, {
    status,
    headers: {
      "cache-control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...headers,
    },
  });
const error = (status: number, message: string) => json({ message }, status);
const deny = () => error(403, "You do not have access to this workspace.");
const invalid = () => error(400, "Check the request fields.");
const conflict = () =>
  error(409, "There is a newer version. Review the changes and try again.");
const gone = () => error(401, "Sign in with ChatGPT to continue.");
const maxBytes = 128 * 1024;
async function parseBody(req: Request) {
  const stream = req.body?.getReader();
  if (!stream) return null;
  let count = 0,
    body = "";
  const decoder = new TextDecoder();
  while (true) {
    const { value, done } = await stream.read();
    if (done) break;
    count += value.byteLength;
    if (count > maxBytes) {
      await stream.cancel();
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch {
    return null;
  }
}

// The Sites gateway owns authentication. Identity is never accepted in app JSON,
// query parameters or a custom browser cookie. Persist only a pseudonymous ID.
export async function api(req: Request, { DB }: Env) {
  const url = new URL(req.url);
  const path = url.pathname;
  const read = req.method === "GET";
  if (!read && req.method !== "POST")
    return error(405, "Method not supported.");
  if (path === "/api/health" && read) {
    await DB.prepare(
      "SELECT version FROM workspaces WHERE owner='health' AND project='health'",
    ).first();
    return json({ ok: true, storage: "D1", product: "wayline-dispatch" });
  }
  const user = req.headers.get("oai-authenticated-user-id");
  const email = req.headers.get("oai-authenticated-user-email");
  if (!user || !email) {
    if (path === "/api/session" && read) return json({ user: null });
    return gone();
  }
  const actor = (await hash("wayline-dispatch/workspace-v1/" + user)).slice(0, 32);
  if (path === "/api/session" && read) return json({ user: { id: actor } });
  const match = /^\/api\/([a-z]+)(?:\/([a-z]+))?$/.exec(path);
  if (!match || !Object.hasOwn(catalog, match[1]))
    return error(404, "Unknown application.");
  const project = match[1] as Key,
    operation = match[2] ?? "";
  const owner = url.searchParams.get("workspace") ?? actor;
  if (!id.safeParse(owner).success) return invalid();
  if (!read) {
    if (
      req.headers.get("origin") !== url.origin ||
      req.headers.get("x-workspace") !== "1" ||
      req.headers.get("x-actor") !== actor
    )
      return deny();
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
      return error(415, "Expected JSON.");
    if (Number(req.headers.get("content-length")) > maxBytes)
      return error(413, "Payload too large.");
  }
  const role = async (): Promise<Role | undefined> =>
    owner === actor
      ? "admin"
      : (
          await DB.prepare(
            "SELECT role FROM grants WHERE owner=? AND project=? AND member=?",
          )
            .bind(owner, project, actor)
            .first<{ role: Role }>()
        )?.role;
  const permission = await role();
  if (!permission) return deny();
  if (read && operation === "access")
    return json({ role: permission, owner, actor });
  if (!read) {
    const minute = Math.floor(Date.now() / 60000);
    const result = await DB.prepare(
      `INSERT INTO write_budget(actor,minute,hits) VALUES(?,?,1)
 ON CONFLICT(actor) DO UPDATE SET minute=excluded.minute,hits=CASE WHEN minute=excluded.minute THEN hits+1 ELSE 1 END
 WHERE minute<>excluded.minute OR hits<90`,
    )
      .bind(actor, minute)
      .run();
    if (!result.meta.changes)
      return json(
        { message: "Too many changes. Please retry in a minute." },
        429,
        { "Retry-After": "60" },
      );
  }
  if (operation === "members") {
    if (permission !== "admin") return deny();
    if (!read) {
      const input = z
        .strictObject({
          member: id,
          role: z.enum(["viewer", "editor", "remove"]),
        })
        .safeParse(await parseBody(req));
      if (!input.success || input.data.member === actor) return invalid();
      const { member, role } = input.data;
      if (role === "remove") {
        await DB.prepare(
          "DELETE FROM grants WHERE owner=? AND project=? AND member=?",
        )
          .bind(actor, project, member)
          .run();
      } else {
        const result = await DB.prepare(
          `INSERT INTO grants(owner,project,member,role)
 SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM grants WHERE owner=? AND project=?)<20
 OR EXISTS (SELECT 1 FROM grants WHERE owner=? AND project=? AND member=?)
 ON CONFLICT(owner,project,member) DO UPDATE SET role=excluded.role`,
        )
          .bind(
            actor,
            project,
            member,
            role,
            actor,
            project,
            actor,
            project,
            member,
          )
          .run();
        if (!result.meta.changes)
          return error(409, "A workspace supports up to 20 collaborators.");
      }
    }
    const entries = await DB.prepare(
      "SELECT member,role FROM grants WHERE owner=? AND project=? ORDER BY member",
    )
      .bind(actor, project)
      .all();
    return json(entries.results);
  }
  if (!read && operation === "optimize" && project === "routes") {
    const d = catalog.routes;
    const args = d.schema.omit({ type: true }).safeParse(await parseBody(req));
    if (!args.success || new Set(args.data.ids).size !== args.data.ids.length)
      return invalid();
    const { ids, departure } = args.data,
      order = d.solve(ids);
    return json({
      order,
      km: d.length(order),
      savedKm: Math.max(0, d.length(ids) - d.length(order)),
      legs: d.itinerary(order, departure ?? "09:00"),
    });
  }
  const domain = catalog[project] as unknown as Domain<
    unknown,
    { type: string }
  >;
  async function latest() {
    const raw = await DB.prepare(
      "SELECT version,snapshot,receipts FROM workspaces WHERE owner=? AND project=?",
    )
      .bind(owner, project)
      .first<Row>();
    return {
      snapshot: raw
        ? {
            version: raw.version,
            state: domain.savedState.parse(JSON.parse(raw.snapshot)),
          }
        : { version: 0, state: domain.initial },
      receipts: raw
        ? (JSON.parse(raw.receipts) as Receipt[])
        : ([] as Receipt[]),
    };
  }
  if (read) {
    const { snapshot, receipts } = await latest();
    if (owner !== actor && !(await role())) return deny();
    const { version, state } = snapshot;
    switch (operation) {
      case "":
        return json(snapshot);
      case "report":
        return json({ version, report: domain.report(state) });
      case "history":
        return permission === "admin"
          ? json(
              receipts.map(({ actor, version, operation, at }) => ({
                actor,
                version,
                operation,
                at,
              })),
            )
          : deny();
    }
    return error(404, "Unknown report.");
  }
  const reset = operation === "reset";
  if (operation && !reset) return error(404, "Unknown command.");
  if (permission === "viewer" || (reset && permission !== "admin"))
    return deny();
  const key = req.headers.get("idempotency-key");
  if (!key || !/^[\w-]{8,100}$/.test(key))
    return error(400, "A unique command ID is required.");
  const schema = reset
    ? z.strictObject({ version: z.int().nonnegative() })
    : z.strictObject({ version: z.int().nonnegative(), action: domain.schema });
  const parsed = schema.safeParse(await parseBody(req));
  if (!parsed.success) return invalid();
  const version = parsed.data.version;
  const fingerprint = await hash(JSON.stringify([operation, parsed.data]));
  function replay(current: Awaited<ReturnType<typeof latest>>) {
    const receipt = current.receipts.find(
      (r) => r.key === key && r.actor === actor,
    );
    if (!receipt) return;
    if (receipt.fingerprint !== fingerprint)
      return error(409, "This command ID is already in use.");
    return json(current.snapshot, 200, {
      "Idempotency-Replayed": "true",
      "Committed-Version": String(receipt.version),
    });
  }
  const current = await latest();
  if (owner !== actor && (await role()) !== "editor") return deny();
  const duplicate = replay(current);
  if (duplicate) return duplicate;
  if (current.snapshot.version !== version) return conflict();
  const action =
    "action" in parsed.data ? (parsed.data.action as { type: string }) : null;
  let next;
  try {
    next = action
      ? domain.apply(current.snapshot.state, action, version + 1)
      : domain.initial;
  } catch (e) {
    if (e instanceof RangeError) return error(422, e.message);
    throw e;
  }
  const snapshot = JSON.stringify(domain.savedState.parse(next));
  if (encoder.encode(snapshot).length > 256 * 1024)
    return error(
      422,
      "This workspace is full. Reset the sample before continuing.",
    );
  const receipts = [
    {
      version: version + 1,
      key,
      fingerprint,
      actor,
      operation: action?.type ?? "reset",
      at: new Date().toISOString(),
    },
    ...current.receipts,
  ].slice(0, 30);
  // Compare revision and membership in the actual write. The snapshot and
  // bounded retry ledger commit as one row, including on competing first writes.
  const result = await DB.prepare(
    `INSERT INTO workspaces(owner,project,version,snapshot,receipts)
 SELECT ?,?,?,?,? WHERE ?=? OR EXISTS(SELECT 1 FROM grants WHERE owner=? AND project=? AND member=? AND role='editor')
 ON CONFLICT(owner,project) DO UPDATE SET version=excluded.version,snapshot=excluded.snapshot,receipts=excluded.receipts,updated_at=CURRENT_TIMESTAMP
 WHERE workspaces.version=excluded.version-1`,
  )
    .bind(
      owner,
      project,
      version + 1,
      snapshot,
      JSON.stringify(receipts),
      actor,
      owner,
      owner,
      project,
      actor,
    )
    .run();
  if (!result.meta.changes) {
    if ((await role()) !== permission) return deny();
    return replay(await latest()) ?? conflict();
  }
  return json({ version: version + 1, state: next }, 200, {
    "Committed-Version": String(version + 1),
  });
}
