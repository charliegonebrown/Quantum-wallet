#!/usr/bin/env bash
# Talon's browser extension, ready to load or to hand to a store.
#
#   scripts/pack-extension.sh <folder> [origin]
#
# With an origin, for tests, it works with the Talon that runs there.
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
