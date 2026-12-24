#!/bin/bash
# Download the 5.4 GB filings file as 12 parallel ranges, then join and check its size.
set -euo pipefail
cd "$(dirname "$0")/../data/raw"
URL="https://huggingface.co/datasets/theaayushbajaj/10-X-raw-v1/resolve/main/10-X_Stage3_parse.parquet"
SIZE=5369988124; N=12; STEP=$(( (SIZE + N - 1) / N ))
[ -f filings.parquet ] && { echo "already here"; exit 0; }
mkdir -p parts
fetch() {
  local i=$1 a=$(( $1 * STEP )); local b=$(( a + STEP - 1 )); (( b >= SIZE )) && b=$(( SIZE - 1 ))
  curl -sSfL --retry 5 -r "$a-$b" -o "parts/$(printf %02d "$i")" "$URL"
}
pids=(); for i in $(seq 0 $((N-1))); do fetch "$i" & pids+=($!); done
for p in "${pids[@]}"; do wait "$p"; done
cat parts/* > filings.tmp
[ "$(stat -f %z filings.tmp)" = "$SIZE" ] || { echo "size mismatch"; exit 1; }
mv filings.tmp filings.parquet; rm -r parts; echo done
