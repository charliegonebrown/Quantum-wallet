# What comes before mainnet

Talon runs on devnet, with test SOL. This is everything that has to be true before it may hold
anything of value, in the order it has to happen, and who can do it. Nothing here is a switch to
flip at the end.

## 1. Others look at it

- [ ] Vector's audit is finished, and its final release is what Talon deploys. *Blueshift*
- [ ] An independent audit of `programs/guard`, the wallet (`lib/`, `app/`), the extension and the
      Android app. SECURITY.md lists the files in the order that matters. *An audit firm that knows Solana programs*
- [ ] A cryptographer's review of how Talon uses Falcon-512: making keys, packing signatures, the prepared
      key that the account stores, the nonce, and the verifier program. *A specialist.* The tests compare two
      implementations with each other and with the verifier. That finds mistakes, and no weakness of the design.
- [ ] A decision on FN-DSA, the standard that Falcon becomes. If its final form differs, either mainnet starts
      with that, or wallets move to new keys later (Vector's `Migrate`, which the audits then have to cover). *The owner*
- [ ] Everything they find is fixed, tested and looked at again.

## 2. The site stops being enough on its own

Whoever can change the website can change what signs. That is acceptable for test SOL only.

- [ ] The code that opens the key and signs comes with the extension and the Android app, in versions that
      are built in public, signed, and don't change by themselves. The site then only shows things, and asks.
- [ ] Every release of the two carries a proof of which source it was built from, and where (GitHub's attestations),
      so that anyone can check a download without having to trust its maker.
- [ ] Two-factor sign-in, with a security key or an authenticator app, on GitHub, Vercel, the domain and
      the e-mail address behind them. *The owner*
- [ ] The rules for `main` are on (`.github/rulesets/main.json`), and a second person has to approve each
      change. *The owner, and that person*
- [ ] An address of its own. A wallet is stored for one web address, so moving later means that everyone
      restores from a backup.
- [ ] Tried on real phones of several makers, with their own fingerprint readers and browsers.

## 3. Who may change the programs

Whoever may change them could take what is in every wallet and every vault in one go. So that can't be up to one
key, and it can't happen at once.

| Way | What it means |
|---|---|
| One wallet, as on devnet now | Fast. One stolen key is enough. Not for mainnet |
| Two of three wallets, and then a wait | No single key is enough, and everybody can see a change coming, with time to take their money out. Each approval is a Falcon-512 signature in Talon, so no ordinary key has a say |
| Nobody | Final. Nothing can be stolen that way, and no mistake can be corrected |

It starts with the second, and ends with the third once the programs have run unchanged for long enough.

The second is built (`lib/council.ts`; how it works is in [SECURITY.md](../SECURITY.md#changing-the-programs-together)). Squads v4 counts
the votes. OtterSec, Neodyme, Trail of Bits and Certora have audited it, and on mainnet nobody can change it. Devnet has another
version of it, which its makers can change. There it is a rehearsal.

- [x] Built, and tried on private copies of Solana, with Squads as it is on devnet and as it is on mainnet: updates that go
      live, one that is stopped, a lost wallet, a stolen one, a stolen GitHub key (`tests/council.ts`, `tests/together.mjs`)
- [x] Who decides, how long a change waits, and what is on its way is said in the app
- [x] Somebody looks: every Talon by itself, and **Watch the programs** every three hours, for anyone who forks this repository
- [ ] On devnet with three real wallets, a real update and a stopped one. *The owner, with two more wallets*
- [ ] On mainnet three people have one each, who share no home, no phone and no employer. A change waits seven days:
      more than twice the longest wait of a vault, so that whoever sees it coming can still take everything out.
- [ ] The auditors have looked at this part too.

## 4. Mainnet gets its own of everything

- [ ] **Programs** at new addresses, with keys made for it. Never the devnet ones.
- [ ] **A second entry in `lib/network.ts`**: its node, chain name, programs, and Circle's USDC there.
      `tests/source.ts` fails until `public/connect.js`, `public/sign-in.mjs` and the Android app say the
      same. The extension's description names the network too.
- [ ] **A node of its own** (`NEXT_PUBLIC_RPC_URL`), and two others to compare it with (`CHECK_RPC_URLS`).
      Solana's public one isn't meant for this. It has to answer `getProgramAccounts` with filters for the loader and for
      Squads, which not every company's does: that is how Talon finds uploads and what is approved.
- [ ] **Two nodes that have to agree** before a site's transaction is signed, on which accounts within its reach are the
      wallet's. They belong to different companies. It is the one thing left that a node can lie about together with a
      site ([SECURITY.md](../SECURITY.md#a-node-that-lies)).
- [ ] **New keys** for deploying, for fees (`RELAYER_KEY` and a backup) and for the recovery of each. The fee
      key holds days of fees, not months. What may be given away in an hour (`lib/budget.ts`) is set again, in real money.
- [ ] **A site of its own.** Devnet stays where it is, so that no one mixes the two up.

Nothing moves over from devnet, and nothing can be taken over from it. A wallet on mainnet has a new key and
another address, since that depends on the programs' addresses. A backup says which network it is for, and doesn't open
on another. A signature made on one network is worth nothing on the other: it covers the addresses of the programs,
and a number that the account was given from that network's own blocks.

## 5. Going live

1. Build the programs in public, from the audited commit. Somebody else builds them too, and gets the same bytes.
2. Deploy them, and hand them to the three wallets of section 3 in the same hour. **Verify programs** then checks both, for mainnet.
3. Run every test against mainnet's programs on a private copy of Solana, and then the short one with a few dollars.
4. Open it to a few people with small amounts, for weeks. Then to everyone.
5. **Watch the programs**, **Verify programs**, **Check the live site** and **Dependencies** run every day, and somebody gets their mail.
6. A reward for whoever finds a hole, before the first large amount is in.

## If something is wrong after that

The site can go back to an earlier version in a minute (docs/RUNBOOK.md). A program can't: a new version has to be
built, tested and approved, and waits as long as section 3 says. Until then, vaults can be frozen by their owners'
recovery keys, and wallets can be emptied to another address by their owners. So the app must be able to tell people.
