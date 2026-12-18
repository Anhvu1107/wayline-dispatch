import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ShieldCheck, LogOut, Users, X, Copy } from "lucide-react";
import { AccessError, call, type AccessInfo } from "./workspace";
import "./access.css";
const Context = createContext<AccessInfo | null>(null);
export const useAccess = () => useContext(Context)!;
export const useCanEdit = () => useAccess().role !== "viewer";
type Member = { member: string; role: "editor" | "viewer" };
type Entry = { version: number; actor: string; operation: string; at: string };
const self = () => location.pathname + location.search;
const auth = (out = false) =>
  (out ? "/signout-with-chatgpt" : "/signin-with-chatgpt") +
  "?return_to=" +
  encodeURIComponent(out ? "/" : self());
function CopyValue({ value, label }: { value: string; label: string }) {
  const [result, set] = useState("Copy");
  return (
    <div className="cloud-id">
      <div>
        <small>{label}</small>
        <code>{value}</code>
      </div>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("Copied");
          } catch {
            set("Select text");
          }
        }}
      >
        <Copy size={14} />
        {result}
      </button>
    </div>
  );
}
function Team({ resource, info }: { resource: string; info: AccessInfo }) {
  const admin = info.role === "admin";
  const [entries, set] = useState<Entry[]>([]),
    [members, list] = useState<Member[]>([]);
  const [pending, wait] = useState(false),
    [warning, warn] = useState("");
  const [tab, open] = useState("Access");
  async function refresh(body?: object) {
    wait(true);
    warn("");
    try {
      const people = await call<Member[]>(
        resource,
        "/members",
        body ? { actor: info.actor, body } : undefined,
      );
      list(people);
      set(await call<Entry[]>(resource, "/history"));
    } catch (e) {
      warn(
        e instanceof RangeError
          ? e.message
          : "Could not update access. Try again.",
      );
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (admin) void refresh();
  }, []);
  return (
    <>
      <CopyValue value={info.actor} label="My workspace ID" />
      {admin ? (
        <>
          <div className="ac-tabs">
            <button
              aria-pressed={tab === "Access"}
              onClick={() => open("Access")}
            >
              Access
            </button>
            <button
              aria-pressed={tab === "Activity"}
              onClick={() => open("Activity")}
            >
              Activity
            </button>
            <button disabled={pending} onClick={() => refresh()}>
              Reload
            </button>
          </div>
          {warning && <p role="alert">{warning}</p>}
          {tab === "Access" ? (
            <>
              <p>
                Your data is private by default. To share this app, ask a
                colleague for their workspace ID. Grant access, then send them
                the link below. Viewers can read. Editors can make changes.
              </p>
              <form
                className="ac-invite"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const body = Object.fromEntries(new FormData(form));
                  if (
                    confirm("Grant " + body.role + " access to this workspace?")
                  )
                    void refresh(body);
                }}
              >
                <label>
                  Colleague’s ID
                  <input
                    autoComplete="off"
                    required
                    name="member"
                    pattern="[0-9a-f]{32}"
                    maxLength={32}
                    placeholder="32 characters"
                  />
                </label>
                <label>
                  Role
                  <select name="role">
                    <option value="viewer">Viewer</option>
                    <option value="editor">Editor</option>
                  </select>
                </label>
                <button className="primary" disabled={pending}>
                  Grant
                </button>
              </form>
              {members.map((m) => (
                <div className="ac-person" key={m.member}>
                  <div>
                    <code>{m.member}</code>
                  </div>
                  <select
                    aria-label={"Role for " + m.member}
                    disabled={pending}
                    value={m.role}
                    onChange={(e) => {
                      if (confirm("Change this user's access?"))
                        void refresh({
                          member: m.member,
                          role: e.target.value,
                        });
                    }}
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <button
                    disabled={pending}
                    onClick={() => {
                      if (confirm("Revoke access to this workspace?"))
                        void refresh({ member: m.member, role: "remove" });
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <CopyValue
                label="Shared link · members only"
                value={
                  location.origin +
                  location.pathname +
                  "?workspace=" +
                  info.actor
                }
              />
            </>
          ) : (
            <>
              <small>Last 30 saved changes · UTC</small>
              {entries.length === 0 && !pending && (
                <p>No changes yet. Save your first action in this app.</p>
              )}
              {entries.map((e) => (
                <div className="ac-event" key={e.version}>
                  <strong>{"v" + e.version + " · " + e.operation}</strong>
                  <small>
                    {e.actor === info.actor ? "You" : e.actor} ·{" "}
                    {e.at.slice(0, 19).replace("T", " ")}
                  </small>
                </div>
              ))}
            </>
          )}
        </>
      ) : (
        <p>
          You are a {info.role} in a shared workspace. Only the owner can manage
          access.
        </p>
      )}
    </>
  );
}
export function Access({
  name,
  resource,
  children,
}: {
  name: string;
  resource: string;
  children: ReactNode;
}) {
  const [info, set] = useState<AccessInfo>();
  const [status, mark] = useState(0);
  const [open, toggle] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      call<AccessInfo>(resource, "/access")
        .then((r) => {
          if (active) {
            set(r);
            mark(200);
          }
        })
        .catch((e) => {
          if (active) mark(e instanceof AccessError ? e.status : 500);
        });
    const expire = (event: Event) => {
      set(undefined);
      toggle(false);
      mark((event as CustomEvent).detail);
    };
    const resume = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener("access-changed", expire);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    void load();
    return () => {
      active = false;
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("access-changed", expire);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [resource]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (status !== 200 || !info)
    return (
      <div className="ac-gate">
        <div className="ac-box">
          <div className="ac-brand">
            <ShieldCheck />
            {name}
          </div>
          {status === 401 ? (
            <>
              <h2>Sign in to Wayline</h2>
              <p>
                Compare delivery routes, then save a run for your next dispatch. Use sample data only.
              </p>
              <a
                className="primary button cloud-cta"
                target="_top"
                href={auth()}
              >
                Sign in with ChatGPT
              </a>
            </>
          ) : status === 403 ? (
            <>
              <h2>Access required</h2>
              <p>Ask the owner to grant access to your workspace ID.</p>
              <a href={location.pathname}>Open my workspace</a>
            </>
          ) : status ? (
            <>
              <p>Could not reach the service.</p>
              <button onClick={() => location.reload()}>Retry</button>
            </>
          ) : (
            <p>Checking sign-in…</p>
          )}
        </div>
      </div>
    );
  return (
    <Context.Provider value={info}>
      <div className="ac-line">
        <div>
          <ShieldCheck size={17} />
          <b>{info.role === "admin" ? "My workspace" : "Shared workspace"}</b>
          <span>{info.role}</span>
        </div>
        {info.role !== "admin" && <a href={location.pathname}>My workspace</a>}
        <button onClick={() => toggle(true)}>
          <Users size={15} />
          Team
        </button>
        <a target="_top" href={auth(true)}>
          <LogOut size={15} />
          Sign out
        </a>
      </div>
      {info.role === "viewer" && (
        <div className="ac-read">
          Read only · You can explore data and reports.
        </div>
      )}
      {open && (
        <dialog
          ref={dialog}
          className="ac-box"
          aria-labelledby="team-title"
          onClose={() => toggle(false)}
        >
          <div className="ac-heading">
            <h2 id="team-title">Workspace access</h2>
            <button
              aria-label="Close panel"
              onClick={() => dialog.current?.close()}
            >
              <X size={16} />
            </button>
          </div>
          <Team resource={resource} info={info} />
        </dialog>
      )}
      <div key={info.actor + info.owner + info.role}>{children}</div>
    </Context.Provider>
  );
}
