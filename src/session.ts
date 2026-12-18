// Keep the CSRF proof in this tab only. The browser manages the HttpOnly cookie.
let proof = "";
export function setProof(value: string) {
  proof = value;
}
export async function request(url: string, options: RequestInit = {}) {
  const atStart = proof;
  const headers = new Headers(options.headers);
  headers.set("X-Workspace", "1");
  if (atStart) headers.set("X-CSRF-Token", atStart);
  const response = await fetch(url, {
    ...options,
    headers,
    cache: "no-store",
    credentials: "same-origin",
  });
  if (proof !== atStart)
    throw new RangeError("Account changed. Please try again.");
  if (atStart && [401, 403].includes(response.status)) {
    setProof("");
    window.dispatchEvent(new Event("session-ended"));
  }
  return response;
}
export async function account<T>(
  path: string,
  input?: object,
  method = input ? "POST" : "GET",
): Promise<T> {
  const response = await request("/api/" + path, {
    method,
    headers: input ? { "Content-Type": "application/json" } : {},
    body: input ? JSON.stringify(input) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok) throw new RangeError(result.message || "Request failed.");
  return result;
}
