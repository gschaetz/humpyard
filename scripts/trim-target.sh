#!/usr/bin/env bash
# Keep Cargo's debug build directory from eating the disk.
#
# Cargo never removes the hashed artifacts a changed feature set, dependency or compiler leaves behind, and every
# integration test file is its own executable, so `target/debug` grows by tens of gigabytes in a day of work (it reached
# 239 GB once). This measures it and, above a limit, removes what is cheapest to rebuild first: `incremental/`, then
# the whole of `target/debug`. It only ever removes `target/debug`: never `target/release`, sources or caches elsewhere.
# Below the limit it does nothing.
#
# usage: scripts/trim-target.sh [max_gb] [target_dir]       (defaults: 30, ./target)
#   TRIM_MAX_MB overrides max_gb, in megabytes (for tests).
set -euo pipefail

max_gb="${1:-30}"
target="${2:-target}"
debug="$target/debug"
limit_mb="${TRIM_MAX_MB:-$((max_gb * 1024))}"

if [ ! -d "$debug" ]; then
  echo "trim-target: no $debug, nothing to do"
  exit 0
fi

size_mb() { echo $(( $(du -sk "$1" 2>/dev/null | cut -f1) / 1024 )); }

before="$(size_mb "$debug")"
if [ "$before" -le "$limit_mb" ]; then
  echo "trim-target: $debug is ${before} MB, under the ${limit_mb} MB limit"
  exit 0
fi

echo "trim-target: $debug is ${before} MB, over the ${limit_mb} MB limit"
if [ -d "$debug/incremental" ]; then
  rm -rf "$debug/incremental"
  now="$(size_mb "$debug")"
  echo "trim-target: removed incremental/, now ${now} MB"
  if [ "$now" -le "$limit_mb" ]; then
    exit 0
  fi
fi
rm -rf "$debug"
echo "trim-target: removed $debug (rebuilt by the next cargo build or test), was ${before} MB"
