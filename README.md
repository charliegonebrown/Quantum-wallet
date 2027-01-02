<p align="center"><img src="brand/icon.svg" width="112" alt="Talon"></p>
<h1 align="center">Talon</h1>
<p align="center">A Solana wallet held by a Falcon-512 (post-quantum) key.<br>
<a href="https://quantum-wallet-green.vercel.app">Open Talon</a> · <a href="https://quantum-wallet-green.vercel.app/apk">Android app</a> · <a href="https://quantum-wallet-green.vercel.app/about">What it is</a><br>
Built by Charliebrown</p>

Public beta on Solana devnet, with test SOL only. It hasn't been audited yet, so it isn't for real money.

## What it does

- **Send and receive** SOL, tokens and NFTs, to an address, a contact or a `.sol` name. Solana previews every transfer first, and Talon stops if the answer isn't what you approved.
- **A vault** with a daily limit, a waiting period and a recovery key, enforced on chain (`programs/guard`). It holds SOL and tokens, each with a daily limit of its own.
- **Every Solana site.** Talon shows what a site's transaction would do before anything is signed, and Solana holds the site to it. On a computer, the browser extension puts Talon in its wallet list. On an Android phone, Talon's app answers sites and other apps the way that Solana set for phones. A site can also add one line itself (`public/connect.js`), and sign people in with a note on Solana.
- **Staking**, and signed messages.
- **An encrypted backup file** that is tested before it counts, fingerprint or Face ID signing, and an app lock.
- Installs on a phone's home screen, or as an Android app, and opens without a connection.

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
Falcon-512 signature. `lib/programs.json` says what each should be, byte for byte.

Their owner's Talon wallet controls all three. **Devnet deploy** only uploads a new version, which
goes live when the owner approves it in Talon, under Settings, Program updates. No secret of this
repository can change them. **Verify programs** checks who controls them. Instead of that one wallet, three can
decide together, and every change then waits for everyone to see. See [SECURITY.md](SECURITY.md).

## Browser extension

`extension/` introduces Talon to every page, in the way that Phantom does (Wallet Standard), and
opens Talon's own window when a site asks for something. It holds no wallet and no key: those stay
on Talon's site, in the same browser. Raise `version` in `extension/manifest.json`, and `main`
releases it once every test has passed. Nothing in it is compiled, so `scripts/pack-extension.sh`
gives anyone the same files.

Add it from [Talon on every site](https://quantum-wallet-green.vercel.app/extension). Sites that
run on mainnet only will list Talon and connect, but can't send anything with it while Talon is
on devnet.

## Signing in to a site

Ordinary wallets sign a message, which a site checks with their Ed25519 key. Talon's key is
Falcon-512, so Solana does the checking: Talon writes a short note there, which moves nothing and
costs the network fee. The note names neither the site nor its code. A site asks with
`talon:signIn`, and checks the answer on its server with one file that needs nothing else,
[`public/sign-in.mjs`](public/sign-in.mjs), which says how. The demo app does exactly that
(`app/try`, `app/api/demo`).

## Android app

`android/` is a small shell around the site: it opens Talon full screen in the phone's own
browser and asks for no permissions. It holds no copy of the app, so it needs a new version
only when the shell itself changes: raise `versionCode` and `versionName` in
`android/build.gradle`, and `main` releases it. To check a download, compare
`apksigner verify --print-certs talon.apk` with `public/.well-known/assetlinks.json`.

It also answers sites in the phone's browser, and other apps, that ask for a wallet with Solana's
[Mobile Wallet Adapter](https://github.com/solana-mobile/mobile-wallet-adapter), which is
what most sites' Connect button does on Android. The shell runs Solana's own library, finds out who
asks, and passes the question to Talon's page (`app/connect`), which holds the wallet. Each payment
is approved there. `android/connect.sh` tries all of it on an emulated phone: a site made with
Solana's kit, an app made with Solana's library, and ones that pretend to be somebody else.

The app contains Google's `android-browser-helper` and Solana's `walletlib` (Apache 2.0), and
`Java-WebSocket` (MIT).

Android takes an update only from the key that signed the app it replaces. The first key came
from `DEVNET_PAYER`. **Give the Android app its own key** replaces it with one from the
`ANDROID_KEY` secret, which the first key vouches for, so phones still take the update
(`scripts/sign-android.sh`). Keep a copy of `ANDROID_KEY` somewhere else.

Wallets are stored per web address. Moving the site to another one means everyone restores
from their backup file, and a new version of this app.

## Checks

| Where | What it proves |
|---|---|
| `.github/workflows/app.yml` | The whole app in a browser, the browser extension on sites that never heard of Talon, the first steps again on an iPhone's browser engine, then a load test. On a private copy of Solana, so it needs no secret and no test SOL. By hand, on live devnet |
| `.github/workflows/android.yml` | The Android app is built, signed, put over the released one on an emulated phone, and used there. Sites and apps ask it for a wallet, and pay with it, on a private copy of Solana. A new version on `main` is then released |
| `.github/workflows/programs.yml` | Attacks on the programs, every vault rule, and updates approved by one wallet or by two of three, on a local validator |
| `.github/workflows/falcon-test.yml` | Talon's Falcon-512 agrees with the code of Falcon's designers. A key survives damaged files and interrupted saving. And a site's transaction takes nothing that wasn't shown: known tricks, and thousands of programs made up at random |
| `.github/workflows/verify.yml` | That devnet runs exactly this source, and who can upgrade it. Weekly |
| `.github/workflows/watch.yml` | Who may change the programs, what code they have, and what was proposed or approved. Every three hours, for anyone who forks this |
| `.github/workflows/site.yml` | That the live site serves exactly what this source builds. Twice a day, and after every change |
| `.github/workflows/dependencies.yml` | No known holes in what the app and the programs are made of. Daily |
| `.github/workflows/gate.yml` | Every change to `main` has passed all of the above that it touches |
| `.github/workflows/devnet.yml` | Builds and tests the programs, then deploys them, or uploads them for their owner to approve. Started by hand |
| `.github/workflows/council.yml` | Nothing by itself. It proposes to the wallets that decide together, and carries out what they approved. Started by hand |

What to do when something breaks is in [docs/RUNBOOK.md](docs/RUNBOOK.md), and what comes before mainnet in
[docs/MAINNET.md](docs/MAINNET.md). For auditors there is [docs/AUDIT-BRIEF.md](docs/AUDIT-BRIEF.md), and for anyone with a
phone and ten minutes [docs/PHONE-TEST.md](docs/PHONE-TEST.md).

## Run it

Deploy to Vercel as it is, with one environment variable: `RELAYER_KEY`, the private
key of a fresh devnet wallet holding a little devnet SOL. Don't reuse `DEVNET_PAYER`.
Or locally, with Node 24: `npm ci && npm run dev`.

| Folder | Holds |
|---|---|
| `app/`, `components/` | The screens |
| `lib/` | Keys, transactions, and reading Solana |
| `programs/guard/` | The vault program |
| `android/` | The Android app |
| `brand/` | The logo, solid and in dots |

The Solana and USDC logos in `public/coins/` are their owners' official files, unaltered, and only
show which coin is meant. They belong to the Solana Foundation and Circle, which have no part in Talon.

## Next

- [ ] Independent audit
- [ ] Lock the programs, once Vector's audit is finished: their owner's wallet gives up its power to change them. It can't be undone, and Talon has no button for it yet
- [ ] [Mainnet](docs/MAINNET.md)
