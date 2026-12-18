import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";
export async function preview() {
  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "app",
          compatibilityDate: "2026-05-01",
          manifest: {
            mainModule: "index.js",
            modules: {
              "index.js": {
                type: "esm",
                contents: readFileSync("dist/server/index.js", "utf8"),
              },
            },
          },
          env: { DB: { type: "d1", id: "test-db" } },
        },
      },
    ],
    host: "127.0.0.1",
    port: 0,
  });
  try {
    const origin = (await mf.ready).origin;
    const db = await mf.getD1Database("DB");
    for (const statement of readFileSync(
      "drizzle/0000_workspace.sql",
      "utf8",
    ).split("--> statement-breakpoint"))
      await db.prepare(statement.trim()).run();
    return { mf, origin, db };
  } catch (e) {
    await mf.dispose();
    throw e;
  }
}
export const visitor = (name) =>
  name
    ? {
        "oai-authenticated-user-id": "synthetic-" + name,
        "oai-authenticated-user-email": name + "@example.test",
      }
    : {};
