import { build } from "esbuild";

await build({
  entryPoints: ["scripts/migrate.ts", "scripts/seed.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outdir: "dist-scripts",
  outExtension: { ".js": ".mjs" },
  external: ["pg-native"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "info",
});
