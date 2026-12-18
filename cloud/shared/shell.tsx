import { Access, useAccess } from "./AccountPanel";
import { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { RotateCcw, CodeXml, RefreshCw, X } from "lucide-react";
import type { ComponentType } from "react";
import type { Domain, ViewProps, Snapshot as Revision } from "./contracts";
import { connect } from "./workspace";
import projects from "../projects.json";
export function mount<State, Action>(
  name: string,
  slug: string,
  resource: string,
  domain: Domain<State, Action>,
  App: ComponentType<ViewProps<State, Action>>,
) {
  type Snapshot = Revision<State>;
  function Workspace() {
    const { actor, role } = useAccess();
    const { read, write } = useMemo(
      () => connect(resource, actor, domain),
      [actor],
    );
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
          failed("Connection unavailable. Check your network and retry.");
      }
    }
    useEffect(() => {
      void refresh();
      const visible = () => {
        if (!document.hidden) void refresh();
      };
      document.addEventListener("visibilitychange", visible);
      const id = setInterval(visible, 20000);
      return () => {
        document.removeEventListener("visibilitychange", visible);
        clearInterval(id);
      };
    }, [read]);
    async function send(action?: Action) {
      if (role === "viewer" || !snapshot || pending.current || error)
        return false;
      pending.current = true;
      serial.current++;
      busy(true);
      warn("");
      try {
        const parsed =
          action === undefined ? undefined : domain.schema.safeParse(action);
        if (parsed && !parsed.success)
          throw new RangeError(parsed.error.issues[0].message);
        const next = await write(
          snapshot.version,
          parsed?.data as Action | undefined,
        );
        update(next);
        if (!parsed) remount((n) => n + 1);
        return true;
      } catch (e) {
        warn(
          e instanceof RangeError
            ? e.message
            : "Could not confirm your change. Review the latest records before retrying.",
        );
        return false;
      } finally {
        pending.current = false;
        busy(false);
        void refresh();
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
          !error && <main>Opening {name}…</main>
        )}
        <footer>
          <span aria-live="polite">
            {saving
              ? "Saving…"
              : error
                ? "Unavailable"
                : !snapshot
                  ? "Loading…"
                  : "Connected · D1 · v" + snapshot.version}
          </span>
          <button disabled={saving} onClick={refresh}>
            <RefreshCw size={14} />
            Refresh
          </button>
          {role === "admin" && (
            <button
              disabled={saving || !snapshot}
              onClick={() => {
                if (
                  confirm(
                    "Restore sample data for " +
                      name +
                      " in this workspace? This replaces your current data for everyone you have invited.",
                  )
                )
                  void send();
              }}
            >
              <RotateCcw size={14} />
              Reset sample
            </button>
          )}
          <a href={projects.find((p) => p.slug === slug)!.source}>
            <CodeXml size={17} />
            Source
          </a>
        </footer>
      </>
    );
  }
  createRoot(document.getElementById("root")!).render(
    <Access name={name} resource={resource}>
      <Workspace />
    </Access>,
  );
}
