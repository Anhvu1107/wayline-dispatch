import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  attemptBudget,
  csrf,
  digest,
  encode,
  password,
  role,
  secret,
  username,
  verify,
} from "./identity.ts";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const registration = z.strictObject({ email, password });
const emailLogin = z
  .strictObject({ email, password: z.string().min(1).max(128) })
  .transform(({ email, password }) => ({ username: email, password }));
const login = z.strictObject({
  username,
  password: z.string().min(1).max(128),
});
const activation = z.strictObject({
  username,
  password,
  code: z.string().trim().length(43),
});
const change = z.strictObject({
  current: z.string().min(1).max(128),
  password,
});
const invite = z.strictObject({ username, role });
const update = z.union([
  z.strictObject({ role }),
  z.strictObject({ disabled: z.boolean() }),
  z.strictObject({ reissue: z.literal(true) }),
]);
type User = {
  workspace: number;
  id: number;
  username: string;
  role: z.infer<typeof role>;
};
type Account = User & {
  hash: string | null;
  invitation: string | null;
  valid_until: number | null;
  disabled: number;
};
const minute = 60000,
  idle = 30 * minute,
  lifetime = 8 * 60 * minute;
const publicUser = ({ id, username, role }: User) => ({ id, username, role });
function reject(reply: FastifyReply, status: number, message: string) {
  return reply.code(status).send({ message });
}
const denied = (reply: FastifyReply) =>
  reject(reply, 403, "Permission denied.");
const missing = (reply: FastifyReply) => reject(reply, 401, "Sign in again.");
const invalid = (reply: FastifyReply) =>
  reject(reply, 401, "Invalid credentials or expired invitation.");
const limited = (reply: FastifyReply) => {
  reply.header("Retry-After", "60");
  return reject(reply, 429, "Too many attempts. Try again in one minute.");
};

export function installAccess(
  api: FastifyInstance,
  db: DatabaseSync,
  resource: string,
  seed: (workspace: number) => void,
) {
  const site = process.env.APP_ORIGIN;
  if (site && (new URL(site).origin !== site || !site.startsWith("https://")))
    throw Error("APP_ORIGIN must be an HTTPS origin without a trailing slash.");
  const prefix = resource.slice(5);
  if (!/^[a-z]+$/.test(prefix)) throw Error("Invalid access scope.");
  const users = prefix + "_users",
    sessions = prefix + "_sessions",
    events = prefix + "_events";
  const cookie = (site ? "__Secure-" : "") + prefix + "_sid";
  const flags =
    "; Path=/api; SameSite=Strict; HttpOnly" + (site ? "; Secure" : "");
  const keyOf = (req: FastifyRequest) =>
    req.headers.cookie
      ?.split(/;\s*/)
      .find((x) => x.startsWith(cookie + "="))
      ?.slice(cookie.length + 1) ?? "";
  const limit = attemptBudget();
  function atomic<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
    }
  }

  db.exec(`
 CREATE TABLE IF NOT EXISTS ${users} (
 id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE,
 role TEXT NOT NULL CHECK(role IN ('viewer','editor','admin')),
 hash TEXT, invitation TEXT, valid_until INTEGER,
 disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1)),
 CHECK((hash IS NULL) != (invitation IS NULL))
 ) STRICT;
 CREATE TABLE IF NOT EXISTS ${sessions} (
 fingerprint TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES ${users}(id),
 seen INTEGER NOT NULL, expires INTEGER NOT NULL
 ) STRICT;
 CREATE INDEX IF NOT EXISTS ${sessions}_owner ON ${sessions}(user_id);
 CREATE TABLE IF NOT EXISTS ${events} (
 id INTEGER PRIMARY KEY, actor TEXT NOT NULL, event TEXT NOT NULL,
 target TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
 ) STRICT;`);
  atomic(() => {
    for (const table of [users, events]) {
      if (
        !db
          .prepare("PRAGMA table_info(" + table + ")")
          .all()
          .some((col) => col.name === "workspace")
      )
        db.exec(
          "ALTER TABLE " +
            table +
            " ADD COLUMN workspace INTEGER NOT NULL DEFAULT 0",
        );
      db.exec(
        "CREATE INDEX IF NOT EXISTS " +
          table +
          "_scope ON " +
          table +
          "(workspace,id)",
      );
    }
  });
  const lookup = db.prepare("SELECT * FROM " + users + " WHERE username=?");
  const account = (name: string) => lookup.get(name) as Account | undefined;
  const auditRow = db.prepare(
    "INSERT INTO " + events + "(actor,event,target,workspace) VALUES (?,?,?,?)",
  );
  function audit(actor: string, event: string, target = "") {
    const owner = account(actor);
    if (owner) auditRow.run(actor, event, target, owner.workspace);
  }
  function issue(id: number) {
    const code = secret();
    db.prepare(
      "UPDATE " + users + " SET invitation=?,valid_until=? WHERE id=?",
    ).run(digest(code), Date.now() + idle, id);
    return code;
  }
  const setupKey = atomic(() => {
    const owner = account("admin");
    if (owner?.hash) return;
    if (owner) return issue(owner.id);
    const code = secret();
    db.prepare(
      "INSERT INTO " +
        users +
        "(username,role,invitation,valid_until) VALUES ('admin','admin',?,?)",
    ).run(digest(code), Date.now() + idle);
    return code;
  });

  const resolve =
    db.prepare(`SELECT u.id,u.username,u.role,u.workspace,s.seen FROM ${users} u
 JOIN ${sessions} s ON s.user_id=u.id WHERE s.fingerprint=? AND u.disabled=0 AND s.expires>? AND s.seen>?`);
  const touch = db.prepare(
    "UPDATE " + sessions + " SET seen=? WHERE fingerprint=? AND seen<?",
  );
  const revoke = db.prepare("DELETE FROM " + sessions + " WHERE user_id=?");
  const remove = db.prepare("DELETE FROM " + sessions + " WHERE fingerprint=?");
  function current(req: FastifyRequest): User | undefined {
    const key = keyOf(req);
    if (!key) return;
    const now = Date.now(),
      fp = digest(key);
    const row = resolve.get(fp, now, now - idle) as
      (User & { seen: number }) | undefined;
    if (row && now - row.seen >= minute) touch.run(now, fp, now - minute);
    return row;
  }
  function start(req: FastifyRequest, reply: FastifyReply, user: User) {
    const now = Date.now(),
      key = secret();
    remove.run(digest(keyOf(req)));
    db.prepare("DELETE FROM " + sessions + " WHERE expires<=? OR seen<=?").run(
      now,
      now - idle,
    );
    db.prepare("INSERT INTO " + sessions + " VALUES (?,?,?,?)").run(
      digest(key),
      user.id,
      now,
      now + lifetime,
    );
    reply.header(
      "Set-Cookie",
      cookie + "=" + key + "; Max-Age=" + lifetime / 1000 + flags,
    );
    return { user: publicUser(user), csrf: csrf(key) };
  }
  function expire(reply: FastifyReply) {
    reply.header("Set-Cookie", cookie + "=; Max-Age=0" + flags);
  }

  const auth = "/api/auth/",
    admin = "/api/admin/";
  const reads = new Set([
    resource,
    resource + "/report",
    resource + "/screenings",
    resource + "/evaluate",
  ]);
  api.addHook("onRequest", async (req, reply) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("X-Frame-Options", "DENY")
      .header("Referrer-Policy", "no-referrer");
    const route = req.routeOptions.url;
    if (
      !site &&
      !/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host ?? "")
    )
      return denied(reply);
    if (!route?.startsWith("/api/")) return;
    reply.header("Cache-Control", "no-store");
    const read = req.method === "GET" || req.method === "HEAD";
    if (!read) {
      const origin = req.headers.origin;
      const expected = site || "http://" + req.headers.host;
      if (
        req.headers["x-workspace"] !== "1" ||
        (origin !== undefined &&
          (origin !== expected ||
            (!site &&
              !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin))))
      )
        return denied(reply);
    }
    if (
      (read && route === auth + "session") ||
      (req.method === "POST" &&
        [auth + "login", auth + "activate", auth + "register"].includes(route))
    )
      return;
    const user = current(req);
    if (!user) return missing(reply);
    const provided = req.headers["x-csrf-token"];
    if ((!read || provided !== undefined) && provided !== csrf(keyOf(req)))
      return denied(reply);
    if (read && reads.has(route)) return;
    if (
      req.method === "POST" &&
      [auth + "logout", auth + "password", resource + "/optimize"].includes(
        route,
      )
    )
      return;
    if (route === resource && req.method === "POST" && user.role !== "viewer")
      return;
    if (
      (route.startsWith(admin) || (read && route === resource + "/history")) &&
      user.role === "admin"
    )
      return;
    return denied(reply);
  });
  api.get(auth + "session", async (req) => {
    const user = current(req);
    return user
      ? { user: publicUser(user), csrf: csrf(keyOf(req)) }
      : { user: null, setupRequired: !account("admin")?.hash };
  });

  api.post(auth + "register", { bodyLimit: 4096 }, async (req, reply) => {
    const parsed = registration.safeParse(req.body);
    if (!parsed.success)
      return reject(
        reply,
        400,
        "Enter a valid email address and a password of 15–128 characters.",
      );
    const { email, password } = parsed.data;
    const release = limit(req.ip, email);
    if (!release) return limited(reply);
    try {
      const hash = await encode(password);
      return atomic(() => {
        const added = db
          .prepare(
            "INSERT INTO " +
              users +
              "(username,role,hash) VALUES (?,'admin',?) ON CONFLICT(username) DO NOTHING",
          )
          .run(email, hash);
        if (!added.changes)
          return reject(
            reply,
            409,
            "Unable to create this account. Try signing in instead.",
          );
        const workspace = Number(added.lastInsertRowid);
        db.prepare("UPDATE " + users + " SET workspace=? WHERE id=?").run(
          workspace,
          workspace,
        );
        seed(workspace);
        audit(email, "registered");
        reply.code(201);
        return start(req, reply, account(email)!);
      });
    } finally {
      release();
    }
  });
  api.post(auth + "activate", async (req, reply) => {
    const parsed = activation.safeParse(req.body);
    if (!parsed.success)
      return reject(
        reply,
        400,
        "Check your username, activation code and password (15–128 characters).",
      );
    const { username: name, code, password } = parsed.data;
    const release = limit(req.ip, name);
    if (!release) return limited(reply);
    try {
      const valid = () => {
        const u = account(name);
        return u &&
          !u.disabled &&
          u.invitation === digest(code) &&
          (u.valid_until ?? 0) > Date.now()
          ? u
          : undefined;
      };
      if (!valid()) return invalid(reply);
      const hash = await encode(password);
      return atomic(() => {
        const user = valid();
        if (!user) return invalid(reply);
        db.prepare(
          "UPDATE " +
            users +
            " SET hash=?,invitation=NULL,valid_until=NULL WHERE id=?",
        ).run(hash, user.id);
        audit(name, "activated");
        return start(req, reply, user);
      });
    } finally {
      release();
    }
  });
  api.post(auth + "login", async (req, reply) => {
    const parsed = z.union([emailLogin, login]).safeParse(req.body);
    if (!parsed.success) return invalid(reply);
    const { username: name, password } = parsed.data;
    const release = limit(req.ip, name);
    if (!release) return limited(reply);
    try {
      const hash = account(name)?.hash;
      const ok = await verify(password, hash);
      return atomic(() => {
        const user = account(name);
        if (!ok || !user || user.disabled || user.hash !== hash) {
          if (user) audit(name, "login_failed");
          return invalid(reply);
        }
        audit(name, "signed_in");
        return start(req, reply, user);
      });
    } finally {
      release();
    }
  });
  api.post(auth + "logout", async (req, reply) => {
    const user = current(req);
    remove.run(digest(keyOf(req)));
    expire(reply);
    if (user) audit(user.username, "signed_out");
    return { ok: true };
  });
  api.post(auth + "password", async (req, reply) => {
    const user = current(req);
    if (!user) return missing(reply);
    const parsed = change.safeParse(req.body);
    if (!parsed.success || parsed.data.current === parsed.data.password)
      return reject(
        reply,
        400,
        "Choose a different password of 15–128 characters.",
      );
    const release = limit(req.ip, user.username);
    if (!release) return limited(reply);
    try {
      const prior = account(user.username)?.hash;
      if (!(await verify(parsed.data.current, prior)))
        return reject(reply, 400, "Current password is incorrect.");
      const hash = await encode(parsed.data.password);
      return atomic(() => {
        if (!current(req) || account(user.username)?.hash !== prior)
          return missing(reply);
        db.prepare("UPDATE " + users + " SET hash=? WHERE id=?").run(
          hash,
          user.id,
        );
        revoke.run(user.id);
        expire(reply);
        audit(user.username, "password_changed");
        return { ok: true };
      });
    } finally {
      release();
    }
  });
  api.get(admin + "members", async (req) =>
    db
      .prepare(
        "SELECT id,username,role,disabled,hash IS NULL AS pending,valid_until FROM " +
          users +
          " WHERE workspace=? ORDER BY id",
      )
      .all(current(req)!.workspace),
  );
  api.get(admin + "events", async (req) =>
    db
      .prepare(
        "SELECT id,actor,event,target,recorded_at FROM " +
          events +
          " WHERE workspace=? ORDER BY id DESC LIMIT 100",
      )
      .all(current(req)!.workspace),
  );
  api.post(admin + "members", async (req, reply) =>
    atomic(() => {
      const actor = current(req);
      if (actor?.role !== "admin") return denied(reply);
      const parsed = invite.safeParse(req.body);
      if (!parsed.success)
        return reject(
          reply,
          400,
          "Use 3–32 letters, numbers, underscores or hyphens, starting with a letter.",
        );
      const { username: name, role } = parsed.data;
      if (account(name)) return reject(reply, 409, "Username already in use.");
      const code = secret();
      db.prepare(
        "INSERT INTO " +
          users +
          "(username,role,invitation,valid_until,workspace) VALUES (?,?,?,?,?)",
      ).run(name, role, digest(code), Date.now() + idle, actor.workspace);
      audit(actor.username, "invited_" + role, name);
      reply.code(201);
      return { username: name, code };
    }),
  );
  api.patch<{ Params: { id: string } }>(
    admin + "members/:id",
    async (req, reply) =>
      atomic(() => {
        const actor = current(req);
        if (actor?.role !== "admin") return denied(reply);
        const parsed = update.safeParse(req.body);
        if (!parsed.success || !/^\d{1,12}$/.test(req.params.id))
          return reject(reply, 400, "Invalid member change.");
        const user = db
          .prepare("SELECT * FROM " + users + " WHERE id=?")
          .get(Number(req.params.id)) as Account | undefined;
        if (!user || user.workspace !== actor.workspace)
          return reject(reply, 404, "Member not found.");
        if (actor.id === user.id)
          return reject(reply, 409, "You cannot change your own access.");
        const edit = parsed.data;
        if ("reissue" in edit) {
          if (user.hash || user.disabled)
            return reject(
              reply,
              409,
              "Only enabled, pending invites can be renewed.",
            );
          audit(actor.username, "invite_renewed", user.username);
          return { username: user.username, code: issue(user.id) };
        }
        if ("role" in edit) {
          db.prepare("UPDATE " + users + " SET role=? WHERE id=?").run(
            edit.role,
            user.id,
          );
          audit(actor.username, "role_" + edit.role, user.username);
          // A previous invitation must never authorize a new privilege level.
          if (!user.hash && !user.disabled)
            return { username: user.username, code: issue(user.id) };
        } else {
          db.prepare(
            "UPDATE " +
              users +
              " SET disabled=?,valid_until=CASE WHEN invitation IS NULL THEN NULL ELSE 0 END WHERE id=?",
          ).run(Number(edit.disabled), user.id);
          audit(
            actor.username,
            edit.disabled ? "disabled" : "enabled",
            user.username,
          );
        }
        revoke.run(user.id);
        return { ok: true };
      }),
  );

  function workspace(req: FastifyRequest) {
    const actor = current(req);
    if (!actor)
      throw Object.assign(new Error("Sign in again."), { statusCode: 401 });
    return actor.workspace;
  }
  return { setupKey, current, audit, workspace };
}
