#!/usr/bin/env bash
# Talon's browser extension, ready to load or to hand to a store.
#
#   scripts/pack-extension.sh <folder> [origin]
#
# With an origin, for tests, it works with the Talon that runs there. Without
# one it also makes <folder>.zip. Nothing is compiled or fetched, so whoever
# packs the same source gets the same archive, to the last byte.
set -euo pipefail
out=$1 origin=${2:-} home=https://quantum-wallet-green.vercel.app
mkdir -p "$out"
cp -r extension/. "$out/"
# What it puts in every page is the very file that sites can load themselves.
cp public/connect.js "$out/connect.js"
if [ -n "$origin" ]; then
  # Patterns for matching have no port.
  sed -i "s#$home/\\*#$(sed -E 's#:[0-9]+$##' <<< "$origin")/*#" "$out/manifest.json"
  sed -i "s#$home#$origin#g" "$out"/*.js
fi
grep -q "$home" "$out/background.js" || [ -n "$origin" ]
if [ -z "$origin" ]; then
  find "$out" -exec touch -d 2026-01-01T00:00:00Z {} +
  rm -f "$out.zip"
  (cd "$out" && find . -type f | LC_ALL=C sort | TZ=UTC zip -q -X -9 "$OLDPWD/$out.zip" -@)
  sha256sum "$out.zip"
fi
