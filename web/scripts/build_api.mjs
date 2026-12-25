// Pack server/ask.ts and what it needs into one file next to the finished site: web/out/api/ask.mjs
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
await build({
  absWorkingDir: web, entryPoints: ["server/ask.ts"], outfile: "out/api/ask.mjs", bundle: true, platform: "node", format: "esm",
  target: "node22", legalComments: "none", logLevel: "warning",
  // Some packages still call require()
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
