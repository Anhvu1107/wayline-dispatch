import { existsSync } from "node:fs";
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { resolve, relative, extname } from "node:path";
const text = (path) => readFileSync(path, "utf8").replace(/^\uFEFF/, "");
const projects = JSON.parse(text("projects.json"));
const files = {};
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".png": "image/png",
};
function register(path, content) {
  const type = types[extname(path)];
  if (!type) throw Error("Unsupported asset " + path);
  const binary = !type.startsWith("text/");
  files[path] = [
    type,
    Buffer.from(content).toString(binary ? "base64" : "utf8"),
    binary,
  ];
}
const entryPoints = {};
for (const { slug } of projects) {
  entryPoints[slug] = "apps/" + slug + "/main.tsx";
  register(
    "/index.html",
    text("apps/" + slug + "/index.html"),
  );
}
const out = "client-build";
const browser = await build({
  entryPoints,
  bundle: true,
  write: false,
  format: "esm",
  jsx: "automatic",
  target: "es2022",
  minify: true,
  legalComments: "none",
  splitting: true,
  chunkNames: "chunks/[hash]",
  assetNames: "fonts/[hash]",
  outdir: out,
  loader: { ".woff2": "file" },
  define: { "process.env.NODE_ENV": '"production"' },
});
for (const f of browser.outputFiles)
  register(
    "/build/" + relative(resolve(out), f.path).replaceAll("\\", "/"),
    f.contents,
  );
for (const { slug } of projects)
  for (const ext of ["css", "js"])
    if (!files["/build/" + slug + "." + ext]) throw Error("Missing " + slug);
mkdirSync("dist/server", { recursive: true });
mkdirSync("dist/.openai", { recursive: true });
if (existsSync(".openai/hosting.json"))
  cpSync(".openai/hosting.json", "dist/.openai/hosting.json");
cpSync("drizzle", "dist/.openai/drizzle", { recursive: true });
await build({
  entryPoints: ["server/index.ts"],
  format: "esm",
  bundle: true,
  platform: "browser",
  target: "es2022",
  minify: true,
  outfile: "dist/server/index.js",
  plugins: [
    {
      name: "assets",
      setup(b) {
        b.onResolve({ filter: /^virtual:assets$/ }, () => ({
          namespace: "client",
          path: "assets",
        }));
        b.onLoad({ filter: /.*/, namespace: "client" }, () => ({
          contents: JSON.stringify(files),
          loader: "json",
        }));
      },
    },
  ],
});
writeFileSync(
  "dist/server/wrangler.json",
  JSON.stringify({
    name: "wayline-dispatch-local",
    main: "index.js",
    compatibility_date: "2026-05-01",
    d1_databases: [
      {
        binding: "DB",
        database_name: "local",
        database_id: "00000000-0000-4000-8000-000000000000",
      },
    ],
  }),
);
console.log(
  Object.keys(files).length,
  "assets and",
  projects.length,
  "apps bundled.",
);
