import ProductArt from "./ProductArt";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  ShieldCheck,
  EyeOff,
  Route as ProductIcon,
  ArrowRight,
  LockKeyhole,
  LogOut,
  Users,
  X,
  Eye,
  FlaskConical,
} from "lucide-react";
import { account, setProof } from "./session";
import "./access.css";

type Role = "viewer" | "editor" | "admin";
type User = { id: number; username: string; role: Role };
type Session =
  { user: User; csrf: string } | { user: null; setupRequired?: boolean };
type Member = User & {
  pending: number;
  disabled: number;
  valid_until: number | null;
};
type Entry = {
  id: number;
  actor: string;
  event: string;
  target: string;
  recorded_at: string;
};
type Invite = { code: string; username: string };
const Permission = createContext(false);
export const useCanEdit = () => useContext(Permission);
const issue = (e: unknown) =>
  e instanceof RangeError
    ? e.message
    : "Server unavailable. Check your connection and try again.";
const roles = (
  <>
    <option value="viewer">Viewer</option>
    <option value="editor">Editor</option>
    <option value="admin">Admin</option>
  </>
);
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return Object.fromEntries(
    Array.from(data.keys(), (k) => [k, String(data.get(k))]),
  );
}
function NewPassword() {
  return (
    <>
      <label>
        New password
        <input
          name="password"
          type="password"
          minLength={15}
          maxLength={128}
          autoComplete="new-password"
          required
        />
      </label>
      <small>Use 15–128 characters. A longer passphrase works well.</small>
      <label>
        Confirm password
        <input
          name="repeat"
          type="password"
          minLength={15}
          maxLength={128}
          autoComplete="new-password"
          required
        />
      </label>
    </>
  );
}

function Login({ enter }: { enter: (s: Session) => void }) {
  const [mode, setMode] = useState<"signin" | "register" | "invite" | "team">(
    "signin",
  );
  const [busy, loading] = useState(false),
    [error, warn] = useState("");
  const [visible, reveal] = useState(false);
  const signUp = mode === "register";
  const invite = mode === "invite";
  const team = mode === "team" || invite;
  function select(next: typeof mode) {
    setMode(next);
    warn("");
    reveal(false);
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    const { email, username, password, repeat, code } = fields(e);
    if (busy) return;
    if ((invite || signUp) && repeat !== password) {
      warn("Passwords do not match.");
      return;
    }
    loading(true);
    warn("");
    try {
      const route = signUp ? "register" : invite ? "activate" : "login";
      enter(
        await account<Session>("auth/" + route, {
          ...(team ? { username } : { email }),
          password,
          ...(invite ? { code } : {}),
        }),
      );
    } catch (e) {
      warn(issue(e));
    } finally {
      loading(false);
    }
  }
  return (
    <>
      <h2>
        {signUp
          ? "Create an account"
          : invite
            ? "Join your team"
            : team
              ? "Team sign-in"
              : "Welcome back"}
      </h2>
      <p>
        {signUp
          ? "Start with a private workspace and sample data."
          : invite
            ? "Use your username and one-time activation code."
            : team
              ? "Use the username your team assigned to you."
              : "Sign in to continue to your workspace."}
      </p>
      <form key={mode} onSubmit={submit}>
        <label>
          {team ? "Username" : "Email address"}
          <input
            name={team ? "username" : "email"}
            type={team ? "text" : "email"}
            required
            maxLength={team ? 32 : 254}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={team ? "Your username" : "you@example.com"}
          />
        </label>
        {invite && (
          <label>
            Activation code
            <input
              name="code"
              autoComplete="one-time-code"
              type="password"
              required
            />
          </label>
        )}
        {invite || signUp ? (
          <NewPassword />
        ) : (
          <div className="login-password">
            <label>
              Password
              <input
                type={visible ? "text" : "password"}
                required
                name="password"
                autoComplete="current-password"
                maxLength={128}
              />
            </label>
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              aria-pressed={visible}
              onClick={() => reveal(!visible)}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary login-submit" disabled={busy}>
          {busy
            ? "Please wait…"
            : signUp
              ? "Create account"
              : invite
                ? "Activate account"
                : "Sign in"}
          <ArrowRight size={17} />
        </button>
      </form>
      <div className="account-links">
        {mode === "signin" && (
          <>
            <span>New here?</span>
            <button disabled={busy} onClick={() => select("register")}>
              Create account
            </button>
          </>
        )}
        {mode !== "signin" && (
          <button disabled={busy} onClick={() => select("signin")}>
            Back to sign in
          </button>
        )}
      </div>
      {!signUp && (
        <div className="team-links">
          {mode !== "team" && (
            <button disabled={busy} onClick={() => select("team")}>
              Team sign-in
            </button>
          )}
          {!invite && (
            <button disabled={busy} onClick={() => select("invite")}>
              I have an invitation
            </button>
          )}
        </div>
      )}
    </>
  );
}

function ChangePassword({ done }: { done: () => void }) {
  const [busy, loading] = useState(false),
    [error, warn] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    const { current, password, repeat } = fields(e);
    if (repeat !== password) {
      warn("Passwords do not match.");
      return;
    }
    loading(true);
    warn("");
    try {
      await account("auth/password", { current, password });
      done();
    } catch (e) {
      warn(issue(e));
    } finally {
      loading(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <p>This signs you out on every device.</p>
      <label>
        Current password
        <input
          required
          type="password"
          name="current"
          autoComplete="current-password"
        />
      </label>
      <NewPassword />
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        Save and sign out
      </button>
    </form>
  );
}
function Members({ me }: { me: User }) {
  const [list, setList] = useState<Member[]>([]),
    [log, setLog] = useState<Entry[]>([]);
  const [invite, show] = useState<Invite>();
  const [busy, loading] = useState(false),
    [error, warn] = useState("");
  const [viewEvents, toggle] = useState(false);
  async function refresh(action?: object, id?: number) {
    loading(true);
    warn("");
    try {
      if (action) {
        const result = await account<Partial<Invite>>(
          "admin/members" + (id ? "/" + id : ""),
          action,
          id ? "PATCH" : "POST",
        );
        if (result.code && result.username)
          show({ code: result.code, username: result.username });
      }
      const [members, entries] = await Promise.all([
        account<Member[]>("admin/members"),
        account<Entry[]>("admin/events"),
      ]);
      setList(members);
      setLog(entries);
    } catch (e) {
      warn(issue(e));
    } finally {
      loading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  function modify(user: Member, action: object, message: string) {
    if (
      confirm(
        message + " " + user.username + "? Existing access will be revoked.",
      )
    )
      void refresh(action, user.id);
  }
  return (
    <>
      <div className="ac-tabs">
        <button aria-pressed={!viewEvents} onClick={() => toggle(false)}>
          Members
        </button>
        <button aria-pressed={viewEvents} onClick={() => toggle(true)}>
          Activity
        </button>
        <button disabled={busy} onClick={() => refresh()}>
          Reload
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {viewEvents ? (
        <>
          <small>Latest 100 events · UTC</small>
          {log.map((row) => (
            <div className="ac-event" key={row.id}>
              <strong>{row.actor}</strong> {row.event.replaceAll("_", " ")}{" "}
              {row.target}
              <small>{row.recorded_at}</small>
            </div>
          ))}
        </>
      ) : (
        <>
          <p>
            Viewers can read reports. Editors can also make changes. Admins
            manage the team and review history.
          </p>
          {invite ? (
            <div className="ac-code" role="status">
              Share this code privately with <b>{invite.username}</b>. It
              expires in 30 minutes and appears only here.
              <code>{invite.code}</code>
              <button onClick={() => show(undefined)}>Hide code</button>
            </div>
          ) : (
            <form
              className="ac-invite"
              onSubmit={(e) => {
                const input = fields(e);
                void refresh(input);
              }}
            >
              <label>
                New username
                <input
                  required
                  name="username"
                  minLength={3}
                  maxLength={32}
                  autoComplete="off"
                />
              </label>
              <label>
                Access<select name="role">{roles}</select>
              </label>
              <button className="primary" disabled={busy}>
                Invite
              </button>
            </form>
          )}
          {list.map((m) => (
            <div className="ac-person" key={m.id}>
              <div>
                <strong>
                  {m.username}
                  {me.id === m.id ? " (you)" : ""}
                </strong>
                <small>
                  {m.disabled
                    ? "Disabled"
                    : m.pending
                      ? (m.valid_until ?? 0) > Date.now()
                        ? "Invited"
                        : "Expired"
                      : "Active"}
                </small>
              </div>
              <select
                aria-label={"Role for " + m.username}
                disabled={busy || me.id === m.id}
                value={m.role}
                onChange={(e) =>
                  modify(
                    m,
                    { role: e.target.value },
                    "Grant " + e.target.value + " access to",
                  )
                }
              >
                {roles}
              </select>
              {me.id !== m.id && (
                <button
                  disabled={busy}
                  onClick={() =>
                    modify(
                      m,
                      { disabled: !m.disabled },
                      m.disabled ? "Enable" : "Disable",
                    )
                  }
                >
                  {m.disabled ? "Enable" : "Disable"}
                </button>
              )}
              {!!m.pending && !m.disabled && (
                <button
                  disabled={busy}
                  onClick={() => modify(m, { reissue: true }, "Renew code for")}
                >
                  Renew code
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </>
  );
}

export function Access({
  name,
  demo,
  children,
}: {
  name: string;
  demo: boolean;
  children: ReactNode;
}) {
  const [session, set] = useState<Session | undefined>();
  const [mode, select] = useState<Role>("editor");
  const [message, tell] = useState("");
  const [panel, open] = useState<"team" | "password">();
  const modal = useRef<HTMLDialogElement>(null);
  const [pending, wait] = useState(false);
  function enter(next: Session) {
    setProof(next.user ? next.csrf : "");
    set(next);
    open(undefined);
    tell("");
  }
  function end(message: string) {
    enter({ user: null });
    tell(message);
  }
  useEffect(() => {
    if (demo) return;
    let active = true;
    account<Session>("auth/session")
      .then((s) => {
        if (active) enter(s);
      })
      .catch((e) => {
        if (active) tell(issue(e));
      });
    const expire = () =>
      end("Your session or access has changed. Sign in again.");
    window.addEventListener("session-ended", expire);
    return () => {
      active = false;
      window.removeEventListener("session-ended", expire);
    };
  }, [demo]);
  useEffect(() => {
    if (panel) modal.current?.showModal();
  }, [panel]);
  async function logout() {
    wait(true);
    try {
      await account("auth/logout", {});
      end("Signed out.");
    } catch (e) {
      tell(issue(e));
    } finally {
      wait(false);
    }
  }
  const user = session?.user;
  if (!demo && !user)
    return (
      <div className="ac-gate">
        <div className="account-frame">
          <div className="account-art">
            <a className="ac-brand" href="./" title="Product overview">
              <ProductIcon size={40} />
              {name}
            </a>
            <ProductArt />
            <div className="product-benefit">
              <h2>One route for every stop.</h2>
              <p>
                Compare delivery sequences, check arrival times and save the
                best run.
              </p>
            </div>
          </div>
          <div className="ac-box">
            <a className="ac-home" href="./">
              ← Wayline overview
            </a>
            {message && <div role="status">{message}</div>}
            {session ? (
              <Login enter={enter} />
            ) : message ? (
              <button onClick={() => location.reload()}>Retry</button>
            ) : (
              <p>Checking session…</p>
            )}
          </div>
        </div>
      </div>
    );
  const role = user?.role ?? mode,
    editable = role !== "viewer";
  return (
    <Permission.Provider value={editable}>
      <div className="ac-line">
        {demo ? (
          <>
            <div>
              <FlaskConical size={15} />
              Role simulation · Browser only
            </div>
            <select
              aria-label="Preview role"
              value={mode}
              onChange={(e) => select(e.target.value as Role)}
            >
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
          </>
        ) : (
          user && (
            <>
              <div>
                <ShieldCheck size={17} />
                <a
                  href="./"
                  className="ac-back"
                  title="Product overview"
                  aria-label="Product overview"
                >
                  ←
                </a>
                <b>{user.username}</b>
                <span>{role}</span>
              </div>
              {role === "admin" && (
                <button onClick={() => open("team")}>
                  <Users size={16} />
                  Team
                </button>
              )}
              <button onClick={() => open("password")}>
                <LockKeyhole size={15} />
                Password
              </button>
              <button onClick={logout} disabled={pending}>
                <LogOut size={15} />
                Sign out
              </button>
              {message && <span role="alert">{message}</span>}
            </>
          )
        )}
      </div>
      {!editable && (
        <div className="ac-read">
          <Eye size={16} />
          Read only · You can explore data and reports.
        </div>
      )}
      {panel && user && (
        <dialog
          className="ac-box"
          aria-labelledby="ac-title"
          ref={modal}
          onClose={() => open(undefined)}
        >
          <div className="ac-heading">
            <h2 id="ac-title">
              {panel === "team" ? "Team & activity" : "Change password"}
            </h2>
            <button
              aria-label="Close panel"
              onClick={() => modal.current?.close()}
            >
              <X size={17} />
            </button>
          </div>
          {panel === "team" ? (
            <Members me={user} />
          ) : (
            <ChangePassword
              done={() => end("Password changed. Sign in again.")}
            />
          )}
        </dialog>
      )}
      {children}
    </Permission.Provider>
  );
}
