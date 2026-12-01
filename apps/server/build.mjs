// Bundle the server and workspace packages into one ESM file.
// Third-party dependencies stay external (installed with `npm ci --omit=dev`),
// which keeps pdfkit's font data and PGlite's WASM assets resolvable.
import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
await build({
  entryPoints: { server: "src/main.ts", backup: "src/cli/backup.ts" },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  plugins: [
    {
      name: "externalize-deps",
      setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (args) => (args.path.startsWith("@reconflow/") ? undefined : { path: args.path, external: true }));
      },
    },
  ],
  banner: { js: "// ReconFlow server bundle" },
});
// Migrations are read at runtime relative to the db package.
cpSync("../../packages/db/migrations", "dist/migrations", { recursive: true });
console.log("server bundle written to apps/server/dist");
