import { z } from "zod";
import type { Domain, Snapshot } from "./contracts";
export type AccessInfo = {
  actor: string;
  owner: string;
  role: "admin" | "editor" | "viewer";
};
const workspace = new URLSearchParams(location.search).get("workspace");
export class AccessError extends Error {
  constructor(public status: number) {
    super("Access has changed.");
  }
}
export async function call<T>(
  resource: string,
  path = "",
  options?: { actor: string; body: unknown; key?: string },
): Promise<T> {
  const url = new URL("/api/" + resource + path, location.origin);
  if (workspace) url.searchParams.set("workspace", workspace);
  const headers = new Headers();
  if (options) {
    headers.set("Content-Type", "application/json");
    headers.set("X-Workspace", "1");
    headers.set("X-Actor", options.actor);
    if (options.key) headers.set("Idempotency-Key", options.key);
  }
  const response = await fetch(url, {
    cache: "no-store",
    credentials: "same-origin",
    method: options ? "POST" : "GET",
    headers,
    body: options ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (response.status === 401 || response.status === 403) {
    window.dispatchEvent(
      new CustomEvent("access-changed", { detail: response.status }),
    );
    throw new AccessError(response.status);
  }
  const json = (await response.json()) as T & { message?: string };
  if (response.status >= 500) throw Error("Service unavailable");
  if (!response.ok) throw new RangeError(json.message || "Change rejected.");
  return json;
}
export function connect<State, Action>(
  resource: string,
  actor: string,
  { savedState }: Domain<State, Action>,
) {
  const schema = z.object({
    version: z.int().nonnegative(),
    state: savedState,
  });
  const read = async () =>
    schema.parse(await call(resource)) as Snapshot<State>;
  async function write(version: number, action?: Action) {
    const key = crypto.randomUUID();
    const send = async () =>
      schema.parse(
        await call(resource, action === undefined ? "/reset" : "", {
          actor,
          body: { version, action },
          key,
        }),
      ) as Snapshot<State>;
    try {
      return await send();
    } catch (e) {
      if (e instanceof RangeError || e instanceof AccessError) throw e;
      return send();
    }
  }
  return { read, write };
}
