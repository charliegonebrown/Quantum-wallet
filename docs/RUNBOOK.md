# When something goes wrong

What to do, in order, for the failures Talon can have. Each starts with how
you'd notice it. Contact for reports: charlieisnhk@gmail.com.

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
   backup takes over by itself below 0.05 SOL.
5. If a deploy broke it: Vercel → Deployments → the last good one → Instant
   Rollback. Then fix forward on a branch, with the full test passing.

## The relayer's key leaks

The fee key can't move anyone's funds: every transfer needs the user's Falcon
signature, and users repay each fee. What's at risk is the key's own balance.

1. Make a new key, on a device that has never held the old one.
2. Put it in Vercel as `RELAYER_KEY` and redeploy.
3. Move what's left on the old key to the new one, if anything is.

## `DEVNET_PAYER` leaks (the most serious)

The guardian that can upgrade Vector, the Falcon verifier and the vault
program is derived from it. Whoever holds it could replace the programs.

1. Make a new `DEVNET_PAYER` secret in GitHub.
2. Run the guardian workflow to hand the upgrade authority from the old
   guardian to the new one (`scripts/guardian.ts`), before the attacker does.
3. Check with the Verify programs workflow that the programs are unchanged.
4. Tell users plainly what happened and what was at risk.

On mainnet this risk ends when the programs are locked forever after the audit.

## GitHub or Vercel account taken over

1. Recover the account; turn on an authenticator app if it wasn't on.
2. Revoke every token and app connection you don't recognise.
3. Roll Vercel back to a deployment from before the takeover, and check recent
   commits to `main` for anything you didn't write.
4. Change `RELAYER_KEY` and `DEVNET_PAYER` (see above): treat both as leaked.

## Devnet is reset

Programs and wallets on devnet disappear.

1. Run the Devnet deploy workflow to put the programs back.
2. Tell users their test wallets need test SOL and activating again. Their
   keys and backup files still work.

## Someone reports a vulnerability

1. Reply to say it arrived. Don't discuss it in public.
2. Reproduce it on a private branch, and write a test that fails because of it.
3. Fix it until that test and the full test pass; deploy.
4. Credit the reporter if they want it, and add it to "Found and fixed" in
   SECURITY.md.
