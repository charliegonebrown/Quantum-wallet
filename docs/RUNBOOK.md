# Running Talon

First how an update of a program goes live. Then what to do, in order, for the
failures Talon can have. Contact for reports: charlieisnhk@gmail.com.

## A new version of a program

1. Merge the change, with `lib/programs.json` updated: `node scripts/check-builds.mjs --write`
   after a build. Write in it what is new (`news`) and which version is live now (`before`).
2. The payer needs test SOL: the upload takes a deposit, which comes back, and a longer
   program keeps a little more for good. The vault program takes about 0.13 SOL in all.
3. Run **Devnet deploy**. For a program that a Talon wallet controls, it uploads the
   new version, hands it to that wallet and stops there.
4. Open Talon with that wallet. The home screen says that a new version waits. Check that
   you expected it, then approve it with your password or fingerprint. It is live seconds later.
5. Run **Devnet deploy** again. It finds nothing to deploy, and tests what is live.
6. Take `before` and `news` out of `lib/programs.json`. **Verify programs** must pass.

Never approve one that you didn't expect: decline it, which deletes it, and find out
who started the deploy. Take most care with Vector and the verifier. Every approval runs
through those two, so a version of them that doesn't work couldn't be replaced.
**Devnet deploy** tests the very builds that it then uploads.

## Handing the programs to a wallet

Done for all three on 24 December 2026. This is for programs that are deployed anew, which
start with the guardian (`scripts/guardian.ts`). It can't be taken back from here: only that
wallet can pass control on, in Talon under Program updates.

1. Save that wallet's backup file in two places apart from the phone, and test it.
2. In Talon, Settings, Signed messages: sign "I will approve updates to Talon".
3. Run **Hand over the programs** with the wallet's address and that signed message.
   Start with `guard`. Do `vector falcon` after the first approval has worked.
4. Write the wallet's address in `verify.yml`, as their owner.

## Sending stops working

Users see "Couldn't send" or the relayer's error, and the home screen may say
Solana has stopped.

1. Open Settings → Network in Talon. If Solana shows as stopped, it's devnet,
   not Talon: wait. Users' funds are safe; nothing to do.
2. Check Vercel → the project → Logs (or runtime errors) for `/api/relay`.
3. If the error says the relayer isn't set up, `RELAYER_KEY` is missing or
   malformed in Vercel's environment variables.
4. If the fee key has run out of SOL, send it devnet SOL. Its address is what
   `GET /api/relay` returns as `payer`. With `RELAYER_KEY_BACKUP` set, the
   backup takes over by itself below 0.05 SOL. Under 0.005 SOL no new wallet is
   turned on. Payments go on, since they repay their fee. Taking SOL out of it
   counts as spending: no new wallet is turned on for an hour.
5. If a deploy broke it: Vercel → Deployments → the last good one → Instant
   Rollback. Then fix forward on a branch, with the full test passing.

## The relayer's key leaks

The fee key can't move anyone's funds: every transfer needs the user's Falcon
signature, and users repay each fee. What's at risk is the key's own balance.

1. Make a new key, on a device that has never held the old one.
2. Put it in Vercel as `RELAYER_KEY` and redeploy.
3. Move what's left on the old key to the new one, if anything is.

## `DEVNET_PAYER` leaks

It pays for deploys. It can't change the programs: their owner's wallet controls them.
What's at risk is the test SOL on it, and the Android app's signature until that has a
key of its own.

1. If the Android app has no key of its own yet, give it one (`ANDROID_KEY`, in the readme).
   This comes first, because the old key has to vouch for the new one.
2. Make a new `DEVNET_PAYER` secret in GitHub. Move the test SOL to its address, and write that
   address in `lib/network.ts` as `deployer`. Keep the old one: if devnet is ever reset, only
   it can put the programs back at the same addresses.
3. Run **Verify programs**: the programs must be unchanged, and still their owner's.
4. In Talon, decline any new version of a program that you didn't start yourself.

## The phone that approves updates is lost or stolen

The wallet's password still stands between a thief and the programs.

1. Restore the wallet from its backup file on another device. It controls the programs again.
2. Make a new wallet there, back it up, and test the backup.
3. Settings, Program updates, Move control to another wallet. The old one has no power after that.
4. Write the new address in `verify.yml`.

Without the backup file or its password, nobody can change those programs again. They keep
working as they are. A fix would mean new programs at new addresses.

## `ANDROID_KEY` leaks

Whoever holds it can sign an app that phones take as an update of Talon's. They would still
have to get people to install it: updates come from this repository's releases.

1. Make a new secret, and change the key once more, with the present one vouching for it
   (`scripts/sign-android.sh change`).
2. Release a new version.

Without it, and without a copy of it, the app can't be updated: people would have to
uninstall it and install a new one. Their wallets are kept by the site, not by the app, but
have them check their backup file first.

## **Check the live site** fails

It says which file or page isn't what this repository builds.

1. If something was merged in the last few minutes, Vercel may still be building it. Run it again.
2. Look at what it prints. A name or a tag that Vercel adds everywhere is harmless: teach
   `scripts/check-site.mjs` exactly that one, and no more.
3. Anything else, and anything you can't explain, is the next section. Tell people not to open
   Talon until it is settled. Their wallets are safe as long as they type no password.

## **Dependencies** fails

Somebody reported a hole in code that Talon uses.

1. Follow the link of its number on osv.dev: does Talon use that part, and can a stranger reach it?
2. Take the version that fixes it: `package.json`, a `Cargo.lock`, or `android/build.gradle`. A change in
   what the programs are built from is a new version of them (see above).
3. If it can't matter here, write its number and the reason in `SEEN` in `scripts/check-dependencies.mjs`.

## GitHub or Vercel account taken over

1. Recover the account; turn on an authenticator app if it wasn't on.
2. Revoke every token and app connection you don't recognise.
3. Roll Vercel back to a deployment from before the takeover, and check recent
   commits to `main` for anything you didn't write.
4. Change `RELAYER_KEY`, `DEVNET_PAYER` and `ANDROID_KEY` (see above): treat them as leaked.
5. In Talon, decline any new version of a program that you didn't start yourself.
6. Run **Check the live site** and **Verify programs**. Both must pass before you tell people that it's over.

## Devnet is reset

Programs and wallets on devnet disappear.

1. Run **Devnet deploy** to put the programs back. The guardian controls them again: hand them over.
2. Tell users their test wallets need test SOL and activating again. Their
   keys and backup files still work.

## Someone reports a vulnerability

1. Reply to say it arrived. Don't discuss it in public.
2. Reproduce it on a private branch, and write a test that fails because of it.
3. Fix it until that test and the full test pass; deploy.
4. Credit the reporter if they want it, and add it to "Found and fixed" in
   SECURITY.md.
