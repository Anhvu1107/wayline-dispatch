import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { RotateCcw, CodeXml, RefreshCw, X } from "lucide-react";
import { initial, apply, schema, type State } from "./domain";
import "./base.css";
import App from "./App";
import "./style.css";

export type Props = {
  state: State;
  send: (action: Parameters<typeof apply>[1]) => Promise<boolean>;
};
type Snapshot = { version: number; state: State };
const demo = import.meta.env.VITE_DEMO === "1";
const endpoint = "/api/routes";
const storageKey = "wayline-dispatch:v1";
const seed = { version: 0, state: initial };
function local(): Snapshot {
  const data = localStorage.getItem(storageKey);
  return data ? JSON.parse(data) : seed;
}
async function current(): Promise<Snapshot> {
  if (demo) return local();
  const res = await fetch(endpoint, { cache: "no-store" });
  if (!res.ok) throw Error("Could not load the workspace.");
  return res.json();
}

function Workspace() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [message, warn] = useState("");
  const [saving, busy] = useState(false);
  const [generation, remount] = useState(0);
  async function refresh() {
    try {
      const next = await current();
      setSnapshot((prev) =>
        !demo && prev && prev.version > next.version ? prev : next,
      );
    } catch {
      warn(
        "Storage unavailable. Check the connection or allow site storage and refresh.",
      );
    }
  }
  useEffect(() => {
    void refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey) void refresh();
    };
    if (demo) window.addEventListener("storage", onStorage);
    const id = demo
      ? undefined
      : setInterval(() => {
          if (!document.hidden) void refresh();
        }, 5000);
    return () => {
      clearInterval(id);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  async function send(action: Parameters<typeof apply>[1]) {
    if (!snapshot || saving) return false;
    warn("");
    busy(true);
    try {
      const parsed = schema.safeParse(action);
      if (!parsed.success) throw Error(parsed.error.issues[0].message);
      const { version, state } = snapshot;
      if (demo) {
        if (local().version !== version) {
          await refresh();
          throw Error("Workspace updated. Please retry.");
        }
        const next = {
          version: version + 1,
          state: apply(state, parsed.data, version + 1),
        };
        localStorage.setItem(storageKey, JSON.stringify(next));
        setSnapshot(next);
      } else {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version, action }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 409) await refresh();
          throw Error(data.message);
        }
        setSnapshot(data);
      }
      return true;
    } catch (err) {
      warn(err instanceof Error ? err.message : "Could not save changes.");
      return false;
    } finally {
      busy(false);
    }
  }
  function reset() {
    if (!demo) {
      warn("");
      void refresh();
      return;
    }
    if (
      confirm(
        "Restore the sample data? Your changes in this browser will be removed.",
      )
    ) {
      localStorage.removeItem(storageKey);
      setSnapshot(seed);
      warn("");
      remount((n) => n + 1);
    }
  }
  return (
    <>
      {message && (
        <aside className="toast" role="alert">
          {message}
          <button aria-label="Dismiss" onClick={() => warn("")}>
            <X size={17} />
          </button>
        </aside>
      )}
      {snapshot ? (
        <App key={generation} state={snapshot.state} send={send} />
      ) : (
        <main>Opening Wayline…</main>
      )}
      <footer>
        <span aria-live="polite">
          {saving
            ? "Saving…"
            : demo
              ? "Local demo · Saved in this browser"
              : "Connected · SQLite"}
        </span>
        <button onClick={reset}>
          {demo ? <RotateCcw size={14} /> : <RefreshCw size={14} />}
          {demo ? "Reset demo" : "Refresh"}
        </button>
        <a href="https://github.com/Anhvu1107/wayline-dispatch">
          <CodeXml size={17} /> Source
        </a>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Workspace />);
