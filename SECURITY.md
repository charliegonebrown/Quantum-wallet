# Security

Experimental. Devnet only. **No independent audit has been done.** The two reviews so
far were made by Claude, the AI that also wrote most of this code.

Report a problem privately: this repository → Security → Report a vulnerability.

## Reporting a vulnerability

Email charlieisnhk@gmail.com with what you found and how to repeat it. Please don't open a public issue
or post about it until it is fixed. You'll get a reply as soon as possible, and credit in the fix if you want it.

Talon is a beta on Solana devnet, with test SOL only, so no real funds are at risk today. Reports still
matter: what you find now is what an attacker would find on mainnet. In scope: this repository, the site at
quantum-wallet-green.vercel.app, and Talon's programs on devnet. Out of scope: Vector and the Falcon verifier
themselves (report those to Blueshift), denial of service by sheer volume, and social engineering.

## Checking the programs

`.github/workflows/verify.yml` builds Vector, the Falcon verifier and the vault program from source,
with no secrets, and checks the bytes against what devnet holds at Talon's addresses. It runs every
Monday; its summary shows each program's hash and whether it matches.

## What an attacker must not be able to do

1. Move SOL out of a wallet without a signature of its Falcon-512 key.
2. Change the receiver, amount or expiry of a signed transfer, or land it twice.
3. Get the key from the encrypted backup without the password.
4. Replace the on-chain programs without a Falcon-512 signature.
5. Take more from the relayer than network fees. Every transaction a wallet signs repays its own fee to the relayer, inside the same signed transaction; only activating a wallet, finishing a vault's waiting transfer and the recovery key's emergency steps are free, within a budget per hour.
6. With a wallet's key alone, take more from its vault than the daily limit, or loosen
   the vault's rules without the waiting period. Two windows can meet, so up to two
   limits can go within 24 hours.

A vault's recovery key is stronger than its owner's: whoever has the recovery file and
its password can take the vault over, though not its SOL beyond the daily limit at once.

## What is trusted

- **Vector and its Falcon verifier** (Blueshift), at the commits in `.github/workflows/devnet.yml`.
  Release candidates, with an audit under way. We change their addresses only.
- **`@noble/post-quantum`** for keys and signing. Its authors audited it themselves; nobody
  independent has. It has no protection against side-channel attacks.
- **Whoever serves the website** (the GitHub and Vercel accounts). A changed page could
  take a password when it is typed. No web wallet can rule this out.
- **The `DEVNET_PAYER` secret**, from which the upgrade guardian's key is derived.
- **The person's device and browser.** With fingerprint signing on, also its passkey provider:
  whoever can pass the phone's screen lock can sign (`lib/passkey.ts`).

## Other sites (Talon Connect)

A site that loads `/connect.js` can ask for two things: the address, and a transaction.
Each opens Talon in its own window, which answers only the site that asked (`event.origin`)
and shows that site's name. Connecting shares only the address. Every transaction is
approved in Talon, after Solana's simulation of it shows what the wallet would lose or gain.

These are the only instructions Talon signs that it didn't write, so they are checked
the same way in the browser and in the relayer (`lib/app-tx.ts`): only this wallet may
sign them; the relayer's key may not appear at all; no Vector, Falcon verifier, vault or
loader calls, except a plain withdrawal from this wallet; no handing accounts or token
authority away. The simulation also flags new token delegates and close authorities.

What it can't stop: a site that asks for a transfer the owner then approves. That is
what the simulation is shown for. Sites can't sign in with a signed message the way
they do with Ed25519 wallets; Talon's signed messages are Falcon and checked in Talon.

## Not quantum-safe, and not ours to fix

Solana's validators and the relayer's fee key use Ed25519. Breaking the fee key loses
the relayer's small balance, not a wallet's. Falcon-512 is not yet a NIST standard, and
the final FN-DSA may be incompatible: accounts can migrate to a new key.

## For an auditor, in order of what matters

| Files | What to check |
|---|---|
| `programs/guard/src/rules.rs`, then `lib.rs` | The vault's rules, and how it reads accounts and moves SOL |
| `lib/vault-ops.ts`, `lib/vault-client.ts` | What vault requests sign, and the recovery file |
| `lib/vault.ts` | Key creation, PBKDF2 and AES-GCM use, backup parsing |
| `lib/passkey.ts` | The second, passkey-encrypted copy of the key |
| `lib/wallet.ts`, `lib/account.ts`, `lib/token.ts` | What is reviewed is what is signed; lost answers |
| `app/api/relay/route.ts` | What the fee key can be made to sign or spend |
| `lib/app-tx.ts`, `lib/app-client.ts`, `app/connect/`, `public/connect.js` | What other sites can get signed, and who the answer goes to |
| `scripts/guardian.ts`, `scripts/devnet-keys.mjs` | Upgrade authority and key derivation |
| `scripts/build-programs.sh`, `.github/workflows/` | Build integrity, where secrets go |
| `proxy.ts`, `next.config.mjs` | Script injection and headers |
| `lib/vector/` | Unchanged from upstream but for addresses and imports |

About 3,000 lines besides `lib/vector`. Tests: `tests/falcon-vault.ts`, `tests/attacks.ts`, `tests/guard.ts`
(14 attacks on the programs) and `tests/app.mjs` (the app in a browser), all on live devnet.

## Found and fixed

- Tests ran third-party code where the upgrade key could be read. They have their own key now.
- A lost connection after signing looked like a failure, inviting a second payment.
- Opening and closing wallets could farm their deposits from the relayer. Owners' SOL pays them now.
- Spam could spend the relayer's SOL on fees. Each signed transaction now repays its fee, and the free ones share an hourly budget.
- An ordinary key could replace the programs. Only the Falcon guardian can now.
- The lock workflow didn't compare the live programs with their source.
- Smaller: weak passwords, ambiguous amounts, sends to non-wallet accounts, two tabs
  creating a wallet at once, unpinned GitHub Actions, inline scripts allowed by the CSP.

## Before any real money

An independent audit of this code; Vector's finished audit and its final release deployed;
the signing code shipped as a signed app or extension rather than a web page.
