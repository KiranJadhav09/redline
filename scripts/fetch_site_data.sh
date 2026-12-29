#!/bin/bash
# Files the website needs that are too large for Git: about 32 MB of results from the live site,
# the search model from Hugging Face and the browser runtime from npm. Skips the 30 GB rebuild.
set -euo pipefail
cd "$(dirname "$0")/../web"
SITE=${SITE:-https://redline-research-eta.vercel.app}
HF=https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main
get() { [ -s "$2" ] || { curl -sSfL --retry 3 --create-dirs -o "$2.part" "$1" && mv "$2.part" "$2"; }; }
export SITE; export -f get
[ -d node_modules ] || npm ci
{
  printf '%s\n' panel.json search.json vectors.bin
  printf 'firm/%s\n' 0.json 1.json 10.json 11.json 2.json 3.json 4.json 5.json 6.json 7.json 8.json 9.json 
  printf 'words/%s.json\n' $(seq 0 127)
} | xargs -P 8 -I{} bash -euc 'get "$SITE/d/{}" "public/d/{}"'
for f in onnx/model_quantized.onnx tokenizer.json tokenizer_config.json config.json special_tokens_map.json; do
  get "$HF/$f" "public/models/minilm/$f"
done
mkdir -p public/ort
cp node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded{,.asyncify}.{mjs,wasm} public/ort/
echo "Website data is ready."
