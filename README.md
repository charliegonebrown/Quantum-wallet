<p align="center"><img src="brand/icon.svg" width="112" alt="Talon"></p>
<h1 align="center">Talon</h1>
<p align="center">A Solana wallet held by a Falcon-512 (post-quantum) key.<br>
<a href="https://quantum-wallet-green.vercel.app">Open Talon</a> · <a href="https://quantum-wallet-green.vercel.app/about">What it is</a><br>
Built by Charliebrown</p>

Public beta on Solana devnet, with test SOL only. It hasn't been audited yet, so it isn't for real money.

## What it does

- **Send and receive** SOL, tokens and NFTs, to an address, a contact or a `.sol` name. Solana previews every transfer first, and Talon stops if the answer isn't what you approved.
- **A vault** with a daily limit, a waiting period and a recovery key, enforced on chain (`programs/guard`).
- **Staking**, signed messages, and **Talon Connect** (`public/connect.js`) for other sites.
- **An encrypted backup file** that is tested before it counts, fingerprint or Face ID signing, and an app lock.
- Installs on a phone's home screen, and opens without a connection.

Each transfer repays its own network fee of 0.000005 SOL inside the transaction it signs.
A relayer sends it, because Solana's own fee payer has to be an ordinary key. That key can
refuse to send a transaction. It can't change one, or move a wallet's funds.

## Devnet programs

| Program | Address |
|---|---|
| Vector | `4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn` |
| Falcon-512 verifier | `Gix6vAHxfo3KAa1Pym61gEjLkT4PKnJQa1esyAA4G8FE` |
| Talon Guard, the vault | `G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR` |

Vector and its verifier are Blueshift's [Vector](https://github.com/blueshift-gg/vector) (MIT, in audit),
changed only in their addresses. Talon Guard is ours. All three can be upgraded only with a
Falcon-512 signature (`scripts/guardian.ts`), and that key comes from the `DEVNET_PAYER` secret.
See [SECURITY.md](SECURITY.md).

## Checks

| Where | What it proves |
|---|---|
| `.github/workflows/app.yml` | The whole app in a browser on live devnet, the first steps again on an iPhone's browser engine, then a load test. On every push |
| `.github/workflows/programs.yml` | Attacks on the programs, and every vault rule, on a local validator |
| `.github/workflows/verify.yml` | That devnet runs exactly this source, and who can upgrade it. Weekly |
| `.github/workflows/devnet.yml` | Builds, deploys and tests the programs. Started by hand |

What to do when something breaks is in [docs/RUNBOOK.md](docs/RUNBOOK.md).

## Run it

Deploy to Vercel as it is, with one environment variable: `RELAYER_KEY`, the private
key of a fresh devnet wallet holding a little devnet SOL. Don't reuse `DEVNET_PAYER`,
which can replace the programs. Or locally, with Node 24: `npm ci && npm run dev`.

| Folder | Holds |
|---|---|
| `app/`, `components/` | The screens |
| `lib/` | Keys, transactions, and reading Solana |
| `programs/guard/` | The vault program |
| `brand/` | The logo, solid and in dots |

## Next

- [ ] Independent audit
- [ ] Lock the programs, once Vector's audit is finished. **Lock programs forever** rebuilds them, checks that devnet runs exactly those builds, and removes their upgrade key. It can't be undone
- [ ] Mainnet
