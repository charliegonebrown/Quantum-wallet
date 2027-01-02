#!/usr/bin/env bash
# Starts a private copy of Solana on this machine, for tests: devnet's rules,
# the programs in programs-out at Talon's addresses, and from devnet the one
# that checks conditions (lib/expect.ts). It answers on http://localhost:8899.
# Anything after the command goes to the validator.
#
#   VECTOR_ID=... FALCON_ID=... GUARD_ID=... scripts/private-solana.sh
#
# GUARD_SO names another vault program to start with. Leaves the tests' key in
# test-keypair.json, and the solana tool set to use it here.
#
# Expects Vector's source in vendor/vector, for the rent it is tested with.
set -euo pipefail
devnet=https://api.devnet.solana.com
# The tests' own key, known to everyone (its seed is 1, then zeros): it holds
# all the SOL here, and may change the programs.
key=EvFUfisEScFuZSqDXagC17m3bpP32B74dseMHtzQ5TNb
echo '[1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,206,204,21,7,220,29,221,114,149,149,28,41,8,136,240,149,173,185,4,77,27,115,214,150,230,223,6,93,104,59,212,252]' > test-keypair.json
solana config set --url localhost --keypair test-keypair.json > /dev/null
nohup solana-test-validator --reset \
  --clone-feature-set --url "$devnet" \
  --upgradeable-program "$VECTOR_ID" programs-out/vector.so "$key" \
  --upgradeable-program "$FALCON_ID" programs-out/falcon.so "$key" \
  --upgradeable-program "$GUARD_ID" "${GUARD_SO:-programs-out/guard.so}" "$key" \
  --clone-upgradeable-program L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95 \
  --account SysvarRent111111111111111111111111111111111 vendor/vector/fixtures/rent.json \
  --mint "$key" "$@" > validator.log 2>&1 &
for _ in $(seq 1 90); do
  if solana -u localhost cluster-version 2> /dev/null; then exit 0; fi
  sleep 2
done
tail -n 60 validator.log
exit 1
