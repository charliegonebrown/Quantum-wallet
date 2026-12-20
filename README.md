# Quantum Wallet

A Solana wallet whose funds are controlled by a Falcon-512 (post-quantum) key.
Built by Charliebrown.

> **Experimental and unaudited. Test networks only. Do not use it with real money.**

It builds on Blueshift's [Vector](https://github.com/blueshift-gg/vector), which is
itself unaudited and not yet deployed.

## Status

- [ ] Falcon account: create, fund, withdraw on a local validator
- [ ] The same on devnet
- [ ] Web wallet: keys, encrypted backup, send and receive
- [ ] Relayer that pays the fees

## What runs where

| File | Purpose |
|---|---|
| `tests/falcon-vault.ts` | Spends from a Falcon account, and checks that four attacks fail |
| `scripts/check-payer.ts` | Checks the `DEVNET_PAYER` secret and its devnet balance |
| `.github/workflows/falcon-test.yml` | Runs both on GitHub Actions |

The network fee is still paid by an ordinary Ed25519 key. That key can refuse to
send a transaction, but it can't change one or move the Falcon account's funds.
