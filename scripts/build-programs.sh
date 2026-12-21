#!/usr/bin/env bash
# Builds Vector and its Falcon-512 verifier under our own addresses: the
# published builds only work at Blueshift's. Nothing else in them changes.
#
#   scripts/build-programs.sh <vector address> <falcon address>
#
# Expects the sources in vendor/vector and vendor/vector-falcon512.
set -euo pipefail

VECTOR=vectorcLBXJ2TuoKuUygkEi6FWqvBnbHDEDWoYamfjV
FALCON=Fa1con512JSkR6QYzxz7Sm3GVs6ETLwoSyexMSrMcHMb
cd "$(dirname "$0")/../vendor"

for address in "$1" "$2"; do
  [[ "$address" =~ ^[1-9A-HJ-NP-Za-km-z]{32,44}$ ]] || { echo "Not an address: $address"; exit 1; }
done
grep -rlE "$VECTOR|$FALCON" vector vector-falcon512 --include='*.rs' --include='*.ts' --exclude-dir=node_modules |
  xargs sed -i "s/$VECTOR/$1/g; s/$FALCON/$2/g"

# The verifier must be built on this Vector, not the published crates, which
# hold Blueshift's address.
cat >> vector-falcon512/Cargo.toml <<'TOML'

[patch.crates-io]
vector-interface = { path = "../vector/crates/verifier" }
vector-signer = { path = "../vector/sdk/rust" }
vector-testing = { path = "../vector/crates/testing" }
TOML
# The exact dependency versions, committed, so every build uses the same code.
cp ../programs/locks/vector-falcon512.Cargo.lock vector-falcon512/Cargo.lock
(cd vector-falcon512 && cargo tree -p vector-falcon512-program -e normal | grep -E 'vector-interface .*vendor/vector/crates/verifier')

mkdir -p ../programs-out
# A stack frame over the limit is only a warning here, and fails on chain.
build() {
  # --locked: a dependency that differs from the lock fails the build instead of changing it.
  (cd "$1" && cargo build-sbf --arch v3 --manifest-path "$2/Cargo.toml" -- --locked) 2>&1 | tee build.log
  if grep -q 'overflows the maximum allowed frame space' build.log; then
    echo "Stack frame overflow in $1"
    exit 1
  fi
}
build vector programs/vector
build vector-falcon512 program
(cd ../programs/guard && cargo test --lib --locked)
build ../programs/guard .
cp ../programs/guard/target/deploy/talon_guard.so ../programs-out/guard.so
cp vector/target/deploy/vector_program.so ../programs-out/vector.so
cp vector-falcon512/target/deploy/vector_falcon512_program.so ../programs-out/falcon.so
cd ../programs-out && ls -l && sha256sum *.so
