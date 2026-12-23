#!/usr/bin/env bash
# Uploads a new version of a program that a Talon wallet controls, and hands
# the upload to that wallet. It isn't live after this: the wallet approves it
# in Talon, under Settings, Program updates.
#
#   scripts/hand-in.sh <name> <file.so> <wallet> <upload keypair>
#
# Uses the network and the paying key that `solana config` names. Run again
# after a failure: it goes on from where it stopped.
set -euo pipefail
name=$1 so=$2 wallet=$3 key=$4
upload=$(solana-keygen pubkey "$key")
copy=$(mktemp)
whole() { solana program dump "$upload" "$copy" > /dev/null 2>&1 && cmp -s "$so" "$copy"; }
owner() { solana program show "$upload" 2> /dev/null | awk '/^Authority:/ {print $2}'; }
if [ "$(owner)" = "$wallet" ]; then
  whole || { echo "::error::$upload is already with $wallet, and isn't this version."; exit 1; }
  echo "$name: $upload is waiting for $wallet already"
  exit 0
fi
# Solana keeps a deposit for the upload, and returns it once the upload is approved or declined.
if [ -z "$(owner)" ]; then
  deposit=$(solana rent "$(($(stat -c %s "$so") + 37))" --lamports | grep -oE '[0-9]+' | tail -n 1)
  has=$(solana balance --lamports | grep -oE '[0-9]+' | head -n 1)
  [ "$has" -gt "$deposit" ] || { echo "::error::$name: uploading takes a deposit of $deposit lamports, and $(solana address) has $has"; exit 1; }
fi
# Whoever controls a program can't make it longer through a wallet, but anyone may pay for more room.
bun scripts/guardian.ts room "$name" "$(stat -c %s "$so")"
# Public devnet drops uploads: each try goes on from the same account, sent to
# the validators first and through the RPC after.
for route in "" "" --use-rpc "" --use-rpc ""; do
  whole && break
  timeout 240 solana program write-buffer "$so" --buffer "$key" --max-sign-attempts 10 $route || { echo "$name: the upload stopped, going on from where it was"; sleep 5; }
done
whole || { echo "::error::$name did not upload"; exit 1; }
solana program set-buffer-authority "$upload" --new-buffer-authority "$wallet" > /dev/null
[ "$(owner)" = "$wallet" ]
echo "$name: $upload waits for $wallet to approve it in Talon (Settings, Program updates)"
