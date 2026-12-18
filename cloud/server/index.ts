import { api, type Env } from "./service";
import assets from "virtual:assets";
const headers = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
};
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(req.url);
      if (url.pathname.startsWith("/api/")) return await api(req, env);
      if (!["GET", "HEAD"].includes(req.method))
        return new Response("Method not allowed", { status: 405 });
      const path = url.pathname.endsWith("/")
        ? url.pathname + "index.html"
        : assets[url.pathname + "/index.html"]
          ? url.pathname + "/index.html"
          : url.pathname;
      const file = assets[path];
      if (!Object.hasOwn(assets, path) || !file)
        return new Response("Page not found", { status: 404, headers });
      const [type, data, binary] = file;
      return new Response(
        req.method === "HEAD"
          ? null
          : binary
            ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
            : data,
        {
          headers: {
            ...headers,
            "content-type": type,
            "cache-control": type.startsWith("text/html")
              ? "no-store"
              : "public, max-age=0, must-revalidate",
          },
        },
      );
    } catch {
      return Response.json(
        { message: "Temporary service error. Retry in a moment." },
        { status: 500, headers: { "cache-control": "no-store" } },
      );
    }
  },
};
