import { randomBytes } from "node:crypto";
import type { InjectOptions } from "fastify";
import { createApi } from "../src/server.ts";

export const password = randomBytes(20).toString("hex");
export const headers = { "x-workspace": "1" };
export type App = ReturnType<typeof createApi>;
export async function sign(
  app: App,
  username = "admin",
  code: string | null | undefined = app.setupKey,
  value = password,
) {
  const res = await app.inject({
    url: code ? "/api/auth/activate" : "/api/auth/login",
    method: "POST",
    headers,
    payload: { username, ...(code ? { code } : {}), password: value },
  });
  if (res.statusCode !== 200) throw Error(res.body);
  return {
    ...headers,
    cookie: String(res.headers["set-cookie"]).split(";")[0],
    "x-csrf-token": res.json().csrf as string,
  };
}
export async function signed(file?: string) {
  const app = createApi(file);
  const session = await sign(app);
  return {
    inject: (input: string | InjectOptions) => {
      const opts = typeof input === "string" ? { url: input } : input;
      return app.inject({ ...opts, headers: { ...session, ...opts.headers } });
    },
    close: () => app.close(),
  };
}
