#!/usr/bin/env bash
# Starts a private copy of Solana on this machine, for tests: devnet's rules,
# and the programs in programs-out at Talon's addresses. It answers on
# http://localhost:8899. Anything after the command goes to the validator.
#
#   VECTOR_ID=... FALCON_ID=... GUARD_ID=... scripts/private-solana.sh
#
# Expects Vector's source in vendor/vector, for the rent it is tested with.
set -euo pipefail
devnet=https://api.devnet.solana.com
# The tests' own key, known to everyone (its seed is 1, then zeros): it holds
# all the SOL here, and may change the programs.
key=EvFUfisEScFuZSqDXagC17m3bpP32B74dseMHtzQ5TNb
nohup solana-test-validator --reset \
  --clone-feature-set --url "$devnet" \
  --upgradeable-program "$VECTOR_ID" programs-out/vector.so "$key" \
  --upgradeable-program "$FALCON_ID" programs-out/falcon.so "$key" \
  --upgradeable-program "$GUARD_ID" programs-out/guard.so "$key" \
  --account SysvarRent111111111111111111111111111111111 vendor/vector/fixtures/rent.json \
  --mint "$key" "$@" > validator.log 2>&1 &
for _ in $(seq 1 90); do
  if solana -u localhost cluster-version 2> /dev/null; then exit 0; fi
  sleep 2
done
tail -n 60 validator.log
exit 1
