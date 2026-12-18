import { Access, useCanEdit } from "./AccountPanel";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { RotateCcw, CodeXml, RefreshCw, X, LayoutGrid } from "lucide-react";
import { schema, apply } from "./domain";
import {
  demo,
  read,
  write,
  restore,
  storageKey,
  type Snapshot,
} from "./workspace";
import "./base.css";
import App from "./App";
import "./style.css";

export type Props = {
  state: Snapshot["state"];
  saving: boolean;
  send: (action: Parameters<typeof apply>[1]) => Promise<boolean>;
};
function Workspace() {
  const canEdit = useCanEdit();
  const [snapshot, update] = useState<Snapshot>();
  const [message, warn] = useState("");
  const [error, failed] = useState("");
  const [saving, busy] = useState(false);
  const [generation, remount] = useState(0);
  const pending = useRef(false);
  const serial = useRef(0);
  async function refresh() {
    if (pending.current) return;
    const request = ++serial.current;
    try {
      const s = await read();
      if (serial.current === request) {
        update(s);
        failed("");
      }
    } catch {
      if (serial.current === request)
        failed(
          demo
            ? "Cannot read saved data. Retry or reset this demo to restore the sample."
            : "Connection unavailable. Check the local server and retry.",
        );
    }
  }
  useEffect(() => {
    void refresh();
    const changed = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) void refresh();
    };
    if (demo) window.addEventListener("storage", changed);
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    const id = demo ? undefined : setInterval(visible, 5000);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      clearInterval(id);
      window.removeEventListener("storage", changed);
    };
  }, []);
  async function send(action: Parameters<typeof apply>[1]) {
    if (!canEdit || !snapshot || pending.current || error) return false;
    pending.current = true;
    serial.current++;
    busy(true);
    warn("");
    const parsed = schema.safeParse(action);
    try {
      if (!parsed.success) throw new RangeError(parsed.error.issues[0].message);
      const next = await write(snapshot, parsed.data);
      update(next);
      return true;
    } catch (e) {
      warn(
        e instanceof RangeError
          ? e.message
          : demo
            ? "Save failed. Check browser storage. Your last saved version is intact."
            : "Could not confirm the save. Check the refreshed records before submitting again.",
      );
      return false;
    } finally {
      pending.current = false;
      busy(false);
      // A second tab may have committed between our write and the storage event.
      void refresh();
    }
  }
  async function reset() {
    if (
      pending.current ||
      !confirm(
        "Restore sample data? This clears only this demo in this browser.",
      )
    )
      return;
    serial.current++;
    try {
      await restore();
      remount((n) => n + 1);
      warn("");
      await refresh();
    } catch {
      failed("Storage unavailable. Allow browser storage to use this demo.");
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
      {error && (
        <div className="recovery spread" role="alert">
          {error}
          <button onClick={refresh}>Retry</button>
        </div>
      )}
      {snapshot ? (
        <div aria-busy={saving} inert={Boolean(error)}>
          <App
            key={generation}
            state={snapshot.state}
            saving={saving}
            send={send}
          />
        </div>
      ) : (
        !error && <main>Opening Wayline…</main>
      )}
      <footer>
        <span aria-live="polite">
          {saving
            ? "Saving…"
            : error
              ? "Unavailable"
              : !snapshot
                ? "Loading…"
                : demo
                  ? "Local demo · Saved in this browser"
                  : "Connected · SQLite"}
          {snapshot && !error ? " · v" + snapshot.version : ""}
        </span>
        <button
          disabled={saving || (demo && !canEdit)}
          onClick={demo ? reset : refresh}
        >
          {demo ? <RotateCcw size={14} /> : <RefreshCw size={14} />}
          {demo ? "Reset demo" : "Refresh"}
        </button>
        <a href="https://github.com/Anhvu1107/wayline-dispatch">
          <CodeXml size={17} /> Source
        </a>
        <a href="https://anhvu1107.github.io/fullstack-showcase/">
          <LayoutGrid size={16} />
          All projects
        </a>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <Access name={"Wayline"} demo={demo}>
    <Workspace />
  </Access>,
);
