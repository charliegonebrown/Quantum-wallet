# For an auditor

What there is to look at, how large it is, and what we'd like to know. Enough for a quote, and to start.

Talon is a Solana wallet whose key is Falcon-512, a post-quantum signature. Solana itself only knows Ed25519, so
a wallet is an account of a program, Blueshift's [Vector](https://github.com/blueshift-gg/vector), which moves what is in it only
for a Falcon signature. That is checked on chain by a second program of theirs. A third one is ours: a vault with a daily limit, a
waiting period and a recovery key. Around them are a web app, a browser extension, an Android app and a server that pays fees.
All of it runs on devnet. No firm has audited any of our code.

Everything is in this repository. Quote for one commit of `main`, and say which: it changes.

## How large it is

Lines that aren't empty, without tests. Vector and its verifier are in an audit of Blueshift's own, and not counted.

| Part | Language | Lines | Where |
|---|---|---|---|
| The vault program | Rust, no_std, pinocchio | 1,000 | `programs/guard/src/` |
| What a wallet signs: payments, the vault, staking, and what a signature rests on | TypeScript | 1,100 | `lib/account.ts`, `wallet.ts`, `token.ts`, `guard.ts`, `vault-ops.ts`, `vault-client.ts`, `stake.ts`, `expect.ts` |
| Keys on the device and in the backup | TypeScript | 600 | `lib/vault.ts`, `passkey.ts`, `words.ts`, `encoding.ts` |
| Transactions that other sites ask for | TypeScript | 700 | `lib/app-tx.ts`, `effects.ts`, `app-client.ts`, `outside.ts` |
| Who asks: sites, apps on a phone, sign-in | TypeScript, JavaScript | 500 | `lib/phone.ts`, `sign-in.ts`, `message.ts`, `public/connect.js`, `public/sign-in.mjs`, `extension/` |
| The server that pays fees | TypeScript | 550 | `app/api/relay/`, `app/api/nft/`, `lib/budget.ts` |
| Changing the programs: one wallet, or three together | TypeScript, shell | 1,050 | `lib/programs.ts`, `council.ts`, `updates.ts`, `components/council.tsx`, `app/settings/programs/`, `scripts/` |
| Reading Solana | TypeScript | 600 | `lib/chain.ts`, `history.ts`, `rpc.ts`, `network.ts` |
| The Android shell | Java | 700 | `android/src/main/java/` |
| Screens | TypeScript | 3,100 | `app/`, `components/` |

It can be done in three parts that don't need each other: the vault program, the wallet, and the cryptography.

## What must hold

[SECURITY.md](../SECURITY.md) has it in eight sentences ("What an attacker must not be able to do"), with who is trusted for what,
and what we know isn't covered. These are our questions.

**The vault program.** For somebody who knows Solana programs.

1. Can anything leave a vault other than within a day's limit, or to whom it was asked for after its wait?
2. With the owner's key alone: can somebody loosen the rules sooner, or keep the recovery key from freezing the vault or taking it back?
3. Can an account stand in for another, also when it is closed and made again, was paid for before it was there, or is the same one twice?
4. Six `unsafe` borrows each claim to be the only one. Are they, also around calls to other programs?
5. Wrapped SOL, tokens with an authority that freezes or closes accounts, and tokens of the program that replaces the original one.

**The wallet.** For somebody who knows wallets.

1. Is everything that the owner is shown covered by the signature, for each kind of step? `lib/vault-ops.ts` has them all.
2. What can another site get that wasn't shown? `lib/app-tx.ts` has the limits that are signed along. Our own tries are in
   `tests/hostile.ts` and `tests/cheats.ts`.
3. A Solana node that lies, alone or together with a site (`lib/expect.ts`, `tests/lies.ts`).
4. What can the fee key be made to sign, or to spend?
5. Three wallets that decide about the programs: can a proposal pass for something else than what Squads would run (`lib/council.ts`, `readChange`)?
   Can an approval be used for something else?
6. Where can the key, or the password, end up: memory, storage, logs, the clipboard, another tab, the phone's backup?
7. Can a site or an app pass for another one, in the browser, the extension or on Android?

**The cryptography.** For a specialist.

1. Keys and signatures come from `@noble/post-quantum` 0.6.1, in JavaScript: 48 random bytes of the browser's make a key. Is the sampling sound
   as browsers run it, and what do its timing and its floating-point numbers give away to somebody in the same browser?
2. The account keeps a prepared form of the public key, 1,024 bytes. Is it bound to the key that it is made from? How is that checked?
3. The address comes from the public key, and a signature covers a digest of the transaction, a number used once and an expiry. Is anything left out?
   Can a signature count twice, on another network, or for a message of ours ("Signed messages", "Sign in")?
4. Encodings: can a signature or a key have two forms that both count?
5. What changes when FN-DSA is final, and can wallets move then?
6. Backup: PBKDF2-SHA-256 with 600,000 rounds, and AES-256-GCM with the address and the public key bound to it. With a fingerprint: a secret
   of the passkey's (WebAuthn PRF), HKDF, AES-256-GCM.

`tests/second-opinion.ts` has the C code of Falcon's designers (PQClean) check all that we make, and the other way round. That finds mistakes,
and no weakness of the design or of the sampling.

## What we know already

So that nobody is paid to find it: whoever serves the website can change what signs; one wallet can still replace the programs on
devnet; two days' limits can meet within 24 hours; what Solana keeps as the deposit of a token account isn't held to anything; Solana's validators
and the fee key use ordinary signatures. SECURITY.md says more on each, and [MAINNET.md](MAINNET.md) what is done about it.

Earlier reviews, all by AI, and what came of them: [1 January 2027](REVIEW-2027-01-01.md), [2 January 2027](REVIEW-2027-01-02.md).

## Running it

Fork it and turn on Actions: every test but the ones on live devnet runs without a secret. `programs.yml` builds the three programs from
source and attacks them on a private copy of Solana. `app.yml` does the same with the whole app in a browser. On your own machine, with Node 24 and Bun 1.2:

```
npm ci
bun tests/cheats.ts          # other sites' tricks, against a model of Solana
bun tests/effects.ts
bun tests/vault.ts           # damaged files, and saving that is cut off
npm run dev                  # the app, on devnet
```

The programs need Rust 1.100.1 and Solana's tools 4.3.0. `.github/workflows/programs.yml` has every step. `cargo test` in `programs/guard` runs the
rules alone, with a million random requests. What we have tried against each part is listed in SECURITY.md ("Tests").

## What we'd like to get

Each finding with a way to repeat it, a test that fails where it can be one, and how bad it is for somebody's money. A second look once it is
fixed. And a report that can be public, whatever it says.

Write to charlieisnhk@gmail.com.
