// Serve the finished website locally, the way a static host does: node scripts/serve.mjs
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../web/out", import.meta.url));
async function api(req, res) {
  const { GET, POST } = await import(new URL("../web/out/api/ask.mjs", import.meta.url));
  const body = req.method === "POST" ? Buffer.concat(await req.toArray()) : undefined;
  const r = await (body ? POST : GET)(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  if (!r.body) return res.end();
  const reader = r.body.getReader();
  res.on("close", () => reader.cancel().catch(() => {}));
  for (let x = await reader.read(); !x.done; x = await reader.read()) res.write(x.value);
  res.end();
}
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
process.chdir(root);
createServer(async (req, res) => {
  if (new URL(req.url, "http://x").pathname === "/api/ask") return api(req, res);
  let file = join(root, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (file.endsWith("/")) file += "index.html";
  const ok = file.startsWith(root) && existsSync(file) && statSync(file).isFile();
  if (!ok) file = join(root, "404.html");
  res.writeHead(ok ? 200 : 404, { "content-type": types[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(Number(process.env.PORT ?? 8160), "127.0.0.1", () => console.log(`http://localhost:${process.env.PORT ?? 8160}`));
