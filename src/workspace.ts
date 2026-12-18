import { request } from "./session";
import { z } from "zod";
import { initial, apply, savedState, type State } from "./domain";
export const demo = import.meta.env.VITE_DEMO === "1";
export const storageKey = "wayline-dispatch:v1";
const endpoint = "/api/routes";
const envelope = z.object({
  version: z.int().nonnegative(),
  state: savedState,
});
export type Snapshot = { version: number; state: State };
type Action = Parameters<typeof apply>[1];

function local(): Snapshot {
  const raw = localStorage.getItem(storageKey);
  return raw === null
    ? { version: 0, state: initial }
    : envelope.parse(JSON.parse(raw));
}
export async function read(): Promise<Snapshot> {
  if (demo) return local();
  const res = await request(endpoint, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Error("Read failed");
  return envelope.parse(await res.json());
}

function locked<T>(fn: () => T): Promise<T> {
  return navigator.locks
    ? navigator.locks.request(storageKey, fn)
    : Promise.resolve().then(fn);
}
export const restore = () => locked(() => localStorage.removeItem(storageKey));

export async function write(
  previous: Snapshot,
  action: Action,
): Promise<Snapshot> {
  const { version } = previous;
  if (demo)
    return locked(() => {
      const now = local();
      if (
        now.version !== version ||
        JSON.stringify(now.state) !== JSON.stringify(previous.state)
      )
        throw new RangeError(
          "Another tab changed this workspace. Review the latest data and retry.",
        );
      const next = {
        version: version + 1,
        state: apply(now.state, action, version + 1),
      };
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  const headers = {
    "Content-Type": "application/json",
    "Idempotency-Key": crypto.randomUUID(),
  };
  const body = JSON.stringify({ version, action });
  const send = async () => {
    const response = await request(endpoint, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(8000),
    });
    const result = await response.json();
    if (response.status >= 500) throw Error("Server unavailable");
    if (!response.ok)
      throw new RangeError(result.message || "Change rejected.");
    return envelope.parse(result);
  };
  // A dropped response is ambiguous. Repeat the same command with its original key.
  try {
    return await send();
  } catch (e) {
    if (e instanceof RangeError) throw e;
    return send();
  }
}
