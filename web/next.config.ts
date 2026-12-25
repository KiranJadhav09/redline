import type { NextConfig } from "next";

// The pages are static files. The one piece of server code, server/ask.ts, is packed separately by scripts/build_api.mjs.
const nextConfig: NextConfig = { output: "export", trailingSlash: true, images: { unoptimized: true } };
export default nextConfig;
