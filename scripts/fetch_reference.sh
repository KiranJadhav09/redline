#!/bin/bash
# Small reference files: index membership, company numbers, return factors, and the search model.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data/raw/finsaber data/raw data/models/minilm/onnx web/public/models web/public/ort
get() { [ -s "$2" ] || curl -sSfL --retry 3 -o "$2" "$1"; }
SP=https://raw.githubusercontent.com/fja05680/sp500/master
FF=https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp
HF=https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main
get "$SP/S%26P%20500%20Ticker%20Intervals.csv" data/raw/sp500_intervals.csv
get https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv data/raw/sp500_now.csv
get https://raw.githubusercontent.com/jadchaar/sec-cik-mapper/main/mappings/stocks/ticker_to_cik.json data/raw/ticker_to_cik.json
for f in F-F_Research_Data_5_Factors_2x3_daily_CSV F-F_Momentum_Factor_daily_CSV; do get "$FF/$f.zip" "data/raw/$f.zip"; done
for f in onnx/model_quantized.onnx tokenizer.json tokenizer_config.json config.json special_tokens_map.json; do get "$HF/$f" "data/models/minilm/$f"; done
# Openly licensed prices for the workbench, whose returns are sent to visitors
get https://huggingface.co/datasets/waylonli/FINSABER-data/resolve/main/data/price/all_sp500_prices_2000_2024_delisted_include.csv data/raw/finsaber/prices.csv
cp -R data/models/minilm web/public/models/
[ -d web/node_modules ] || (cd web && npm install)
cp web/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded{,.asyncify}.{mjs,wasm} web/public/ort/
