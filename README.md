# Talon

A Solana wallet whose funds are controlled by a Falcon-512 (post-quantum) key.
Built by Charliebrown.

> **Experimental and unaudited. Test networks only. Do not use it with real money.**

It builds on Blueshift's [Vector](https://github.com/blueshift-gg/vector) (MIT),
which is itself unaudited. We run our own devnet copy, changed only in its addresses. Talon Guard is ours.

## Devnet programs

| Program | Address |
|---|---|
| Vector | `4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn` |
| Falcon-512 verifier | `Gix6vAHxfo3KAa1Pym61gEjLkT4PKnJQa1esyAA4G8FE` |
| Talon Guard, the vault | `G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR` |

Their upgrade authority is a Falcon-512 account (`scripts/guardian.ts`), so no ordinary
key can replace them. Its key comes from the `DEVNET_PAYER` secret: whoever has that
secret can still upgrade. See [SECURITY.md](SECURITY.md).

## Status

- [x] Falcon account: create, fund, withdraw on a local validator
- [x] The same on devnet
- [x] Web wallet: keys, encrypted backup, send and receive SOL
- [x] Relayer that pays the fees
- [x] SPL tokens, contacts, QR scanning, fingerprint signing
- [x] Vault: daily limit, waiting period and recovery key, enforced on chain (`programs/guard`)
- [x] Upgrades need a Falcon-512 signature
- [ ] Independent audit
- [ ] Programs locked for good

## What runs where

| File | Purpose |
|---|---|
| `tests/falcon-vault.ts` | Spends from a Falcon account, and checks that four attacks fail |
| `tests/attacks.ts` | 14 attacks straight on the programs, all of which must fail |
| `.github/workflows/falcon-test.yml` | Runs it on GitHub Actions |
| `.github/workflows/devnet.yml` | Builds, deploys and tests the programs on devnet (started by hand) |

The network fee is still paid by an ordinary Ed25519 key. That key can refuse to
send a transaction, but it can't change one or move the Falcon account's funds.

## Run the app

Deploy to Vercel as it is, with one environment variable: `RELAYER_KEY`, the private
key of a fresh devnet wallet holding a little devnet SOL. Don't reuse `DEVNET_PAYER`,
which can replace the programs. Or locally, with Node 24: `npm ci && npm run dev`.

`tests/app.mjs` uses the whole app in a browser against live devnet on every push.

## Lock the programs

**Not yet.** Vector is still in audit, and a locked program can't take its fixes.

Actions → **Lock programs forever** rebuilds Vector and its verifier from source, checks that devnet
runs exactly those builds, and removes their upgrade key. It can't be undone.
