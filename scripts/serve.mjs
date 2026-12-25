// Serve the finished website locally, the way a static host does: node scripts/serve.mjs
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../web/out", import.meta.url));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
createServer((req, res) => {
  let file = join(root, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (file.endsWith("/")) file += "index.html";
  const ok = file.startsWith(root) && existsSync(file) && statSync(file).isFile();
  if (!ok) file = join(root, "404.html");
  res.writeHead(ok ? 200 : 404, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(8160, "127.0.0.1", () => console.log("http://localhost:8160"));
