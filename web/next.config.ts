import type { NextConfig } from "next";

// A fully static site: no server, no database, no secret keys.
const nextConfig: NextConfig = { output: "export", trailingSlash: true, images: { unoptimized: true } };
export default nextConfig;
