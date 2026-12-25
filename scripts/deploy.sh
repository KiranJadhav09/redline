#!/bin/bash
# Put the finished website on Vercel. The first run opens a browser so you can sign in.
set -euo pipefail
cd "$(dirname "$0")/../web"
npm run build
cd out
rm -f _next/static/media/*.wasm  # unused copy of ort/; keeps the upload under 100 MB
npx --yes vercel@69 whoami >/dev/null 2>&1 || npx --yes vercel@69 login
npx --yes vercel@69 deploy --prod --yes --project redline-research --create-if-missing
