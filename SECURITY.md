# Security

Experimental. Devnet only. **No independent audit has been done.** The reviews so far were
made by AI: by Claude, which also wrote most of this code, and two of its source by ChatGPT, on
[1 January](docs/REVIEW-2027-01-01.md) and [2 January 2027](docs/REVIEW-2027-01-02.md), each answered point by point.
What has to happen before mainnet is in [docs/MAINNET.md](docs/MAINNET.md), and what an auditor needs to start in
[docs/AUDIT-BRIEF.md](docs/AUDIT-BRIEF.md).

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
Monday; its summary shows each program's hash, whether it matches, and who can change it.

`lib/programs.json` names the version of each program that this source builds. Talon offers its
owner to approve only that one, after comparing the whole upload with it, byte for byte.

`.github/workflows/watch.yml` asks Solana every three hours who may change the programs, what code they have, and
what was proposed or approved (`scripts/watch.ts`). Neither has a secret. Fork this repository and turn on Actions,
and both watch for you too.

## What an attacker must not be able to do

1. Move SOL out of a wallet without a signature of its Falcon-512 key.
2. Change the receiver, amount or expiry of a signed transfer, or land it twice.
3. Get the key from the encrypted backup without the password.
4. Replace the on-chain programs without a Falcon-512 signature of their owner's Talon wallet. Once several wallets decide
   together: without two of the three, or before everybody had the time to see it.
5. Take more from the relayer than some network fees. Every transaction a wallet signs repays its own fee to the
   relayer, inside the same signed transaction. Two steps are free: turning a wallet on, and finishing a vault's
   waiting transfer. They share a budget of 300 fees an hour, whichever server is asked, and each ends with a check
   by Solana itself that the relayer's key still holds its reserve. A transaction that passes every check and then
   fails on Solana costs the relayer that fee too. After 2,000 of them in an hour it sends nothing more for other
   sites, and after 8,000, or with only 0.005 SOL left, nothing but emergencies (`lib/budget.ts`). The recovery key's
   emergency steps, to freeze and to cancel, always go out, and can't be repeated.
6. With a wallet's key alone, take more from its vault than the daily limit, or loosen
   the vault's rules without the waiting period. Two windows can meet, so up to two
   limits can go within 24 hours. The same holds for each token in it, by that token's own
   limit, which starts at nothing: until its owner sets one, all of it waits.
7. Have a wallet sign another site's transaction that takes more of its SOL or ordinary tokens than its owner was
   shown, or that lets somebody into them who wasn't shown.
8. Have an owner sign something else than they think, by lying to Talon about what is on Solana.

A vault's recovery key is stronger than its owner's: whoever has the recovery file and
its password can take the vault over, though not what is in it beyond the daily limits at once.
Freezing or taking over a vault also voids everything that was waiting, for SOL and for tokens.
A vault holds SOL and tokens of the original Token program. It doesn't know Token-2022, and Talon
doesn't offer to put such tokens in. SOL belongs at the vault's own address. What somebody sends as plain SOL to one of its
token accounts instead isn't under its rules: it goes to the owner once that account is empty and closed.

## What is trusted

- **Vector and its Falcon verifier** (Blueshift), at the commits in `.github/workflows/devnet.yml`.
  Release candidates, with an audit under way. We change their addresses only.
- **`@noble/post-quantum`** for keys and signing. Its authors audited it themselves; nobody
  independent has. It has no protection against side-channel attacks.
- **Whoever serves the website** (the GitHub and Vercel accounts). A changed page could
  take a password when it is typed, or use the key that a fingerprint opens. No web wallet can rule
  this out. **Check the live site** compares what the site serves with what this source builds, every
  file and header of it, twice a day and after each change (`scripts/check-site.mjs`). Anyone can run the
  same. It finds a change that it is given itself, after the fact. It doesn't find one that is made for a single
  visitor, or hidden from this check, nor one in what the server works out, such as the preview of a transaction.
- **The Solana node that Talon reads from**, for what only informs: balances, history, whether something arrived. It
  can show a wrong number, hide something, or hold a transaction back and let it land later. What an owner signs
  doesn't depend on it, as the next part says.
- **The owner's Talon wallet**, which controls all three programs: a new version goes live on its
  signature alone, at once. Whoever had that key could put a program live that takes what is in
  every wallet and every vault. Without that wallet's backup, nobody can change them again. Three wallets that
  decide together end this ([below](#changing-the-programs-together)). That is built, and waits for two more of them.
- **The `DEVNET_PAYER` secret**, which pays for deploys, and signs the Android app until that has a
  key of its own. It has no power over the programs since they were handed to their owner.
- **The `ANDROID_KEY` secret**, once the Android app has it: whoever holds it can sign an update of the
  app. The app only opens the site, and holds no key.
- **The person's device and browser.** With fingerprint signing on, also its passkey provider:
  whoever can pass the phone's screen lock can sign (`lib/passkey.ts`).

## A node that lies

Talon reads Solana from one node, and whoever runs that, or gets into it, could answer with anything: that an upload is
the version Talon expects, that an address is the owner's vault, that somebody else's key is its recovery key, that a
token divides into thousands more than it does. So whatever a step rests on goes into the transaction as a condition, and
the owner's signature covers it (`lib/expect.ts`). Solana checks the conditions before anything else. If one isn't so, all
of it is undone.

| Step | Signed along with it |
|---|---|
| Putting a program's update live | The upload's length, and a hash of all of its code |
| Putting something into a vault | That the address is a vault of this wallet's |
| Changing a vault's rules | Its recovery key, limit and waiting time as they were shown |
| A token's limit, or sending it from a vault | How many decimals the token has. In other transfers Solana checks that itself |
| A site's transaction | What the wallet had in every account of its own within reach, if there is room for it |

The comparing is done by [Lighthouse](https://github.com/Jac0xb/lighthouse), a program that only reads. It was audited,
devnet and mainnet have the same code, and on mainnet nobody can change it. It gets no signature from Talon.

A payment is looked at before it is signed, so there is nothing that a node could send on while its owner still reads. And
if Talon is told that something failed, it remembers what that was. Should it go through after all, the wallet's next
signature would start from it, and Talon says so instead of doing it twice. What Solana keeps as a deposit is never taken to be more
than it ever was.

`tests/lies.ts` puts a liar between Talon and Solana, and tries each of these.

What is left: in a site's transaction, a node that works together with the site could leave out that an account is the
wallet's. Then nothing holds that one. On mainnet, two nodes will have to agree ([docs/MAINNET.md](docs/MAINNET.md)).

## Changing the programs together

Instead of one wallet, three can decide (`lib/council.ts`). Two of them have to approve a change, each in Talon, with a
Falcon-512 signature. Then it waits, a day on devnet, and anybody can see it. Until it is carried out, two can stop it.
[Squads](https://github.com/Squads-Protocol/v4) counts the votes and has the power over the programs: a program that four firms
have audited, and that nobody can change on mainnet.

| Who | What they can do | What they can't |
|---|---|---|
| One of the wallets | Approve, decline, want it stopped, carry out what was approved and has waited | Anything alone, or sooner |
| GitHub's key | Upload, propose, carry out what was approved and has waited | Approve. It has no vote |
| Everybody | See who decides, what is proposed, and when something approved can happen | |

What others say of a proposal counts for nothing. Talon reads what Squads would run, and knows it only if that is, byte for
byte, what Talon would write itself for one of four changes: a version that this source builds, an upload thrown away, the
programs taken over from the wallet that has them, or one member's place going to another. A new member can't get more than
the old one had, and a vote only goes to a Falcon wallet. Anything else can be declined there, and not approved. Each approval is
signed with a hash of exactly that proposal, and with who decides and how long it waits (`lib/expect.ts`). An update also carries the
hash of its code: if the upload holds something else, Solana refuses, even if all three have approved.

If something was approved that Talon doesn't know, every Talon says so on its home screen, with when it can happen. That is what the
wait is for. **Watch the programs** fails then, too.

What is left:

- On devnet, Squads isn't the version of mainnet, and its makers can change it. There this is a rehearsal.
- What was approved still counts after one of those who approved it lost their place. So it is stopped first (docs/RUNBOOK.md).
- Somebody with two of the wallets can put anything live, after the wait. Somebody with GitHub's key can propose as much as
  they pay deposits for. That decides nothing. Talon shows what is approved first, then what it knows, and each proposal has a
  number and a link, so that nobody has to find it among others.
- Two wallets on one phone, or with one person, are one. And as long as all three sign on one website, so are they, for
  whoever can change that. What is left then is the wait, and **Watch the programs**.

No other site can have a wallet vote: Talon signs nothing for a site that names the council (`lib/app-tx.ts`).

## Other sites (Talon Connect)

A site can ask for three things: the address, a transaction, and to sign its visitor in.
Each opens Talon in its own window, which shows the site's name and answers only that site.
Connecting shares only the address. Talon first asks Solana what a transaction would do, without
signing anything, and shows what the wallet would lose or gain, who could spend its tokens from then
on, and any note that it writes. Only then can its owner approve it.

What was shown is signed as well (`lib/app-tx.ts`, `Limits`). The transaction ends with instructions of
Talon's own. If one of them fails, Solana undoes all of it:

- So much SOL, and so much of each token, must still be there: what was shown, give or take 5%.
- Each token account must still be the wallet's, for that very token, and nobody else may close it.
- Who else may spend from it, and how much, is set to what was shown.
- Where the wallet had no account for a token in the end, there mustn't be one now. Else somebody could be let into
  it, for what arrives later.

So a program that behaves while it is looked at, and steals when it counts, gets nothing. Nor does one that gets
no signature, but hides what a site's own instructions do beside it, or one that a token's maker has called at each
transfer (Token-2022). Talon looks once more when its owner says yes, and shows it again if it got worse meanwhile.
Right before sending, the relayer sees whether anything of the wallet's within reach has changed since: money that
arrived meanwhile could pass for what the site promised, and somebody could have opened an account for it. As it lands,
Solana compares what the wallet has once more, unless the transaction is so large that there is no room for that.

That covers SOL and ordinary tokens. It doesn't cover what Solana keeps in a token
account as its deposit: a program with the wallet's signature could take what is above today's, about a thousandth of a
SOL in an older account. And what a wallet keeps in other programs can't be held to anything. So Talon says when a program that it can't read gets the wallet's signature, and warns when something
of the wallet's is within that program's reach: an account that names it, a locked token, as some NFTs are, a token that
it controls, tokens that it shares with others or may spend for them, or compressed NFTs.

Who asks is what the browser says, never what the message says. A site that loads
`/connect.js` opens the window itself, and is known by `event.origin`. With the extension
(`extension/`), the browser tells its background script which site a request came from. That
script opens the window, and gives the answer to the same site alone, even if the tab has moved
on. Talon takes the extension's word only from within its own page, where no site can speak. The
extension has no access to the wallet, and one permission, to remember which window is whose.

On an Android phone, a site opens Talon's app and speaks to it on a line that only the two can read
(Mobile Wallet Adapter, with Solana's own library). The app holds no key and decides nothing: it
opens Talon's page in the browser that has the wallet, and passes on what was asked, and by whom.
The browser makes that line only for the app that this site vouches for
(`public/.well-known/assetlinks.json`), and Talon's page listens to no other. A site is known by the
`Origin` that the browser puts on the line, and an app by the name that Android has for it, whatever
either says about itself. What was granted to one is refused to any other. Someone who installed a
hostile app that works together with a site could see a wrong name there. They'd still have to
approve what Talon shows.

These are the only instructions Talon signs that it didn't write, so they are checked
the same way in the browser and in the relayer (`lib/app-tx.ts`): only this wallet may
sign them; the relayer's key may not appear at all; no Vector, Falcon verifier, vault or
loader calls, except a plain withdrawal from this wallet, and none of those programs handed to
another one, which could call it; no staking calls; no handing accounts or token authority away, nor
letting somebody else close one, and no closing one with its deposit going elsewhere. The wallet's second
address, which two of Solana's own programs take deposits from, signs for those two only, and may not be left with more than it had.
Nor may tokens arrive in an account of the wallet's where Talon doesn't look for them, or the account where people send it a
token be opened for somebody else.

What Solana says is read from every account that the transaction can change, and if one can't be
read, nothing is signed (`lib/effects.ts`). Addresses that a site keeps in a table on Solana are
looked up first, and signed as themselves. Delegates and close authorities are compared by who they
are and how much they may spend, whether an instruction names them or a program does it.

What it can't stop: a site that asks for a transfer the owner then approves. That is
what the preview is for.

Signing in is a note on Solana that Talon writes itself: a hash of the site's origin, the
address, and a code from the site's server. The hash hides the site, and ties the note to it, so
a site can't use a note that was meant for another, nor pass one on. Talon refuses to write a
note that a site brings if it would sign its owner in anywhere else. The check that sites run
(`public/sign-in.mjs`) counts only a note that Talon's program ran itself, because a program
that a site's transaction calls could write any words with the wallet's signature.

## Not quantum-safe, and not ours to fix

Solana's validators and the relayer's fee key use Ed25519. Breaking the fee key loses
the relayer's small balance, not a wallet's. Falcon-512 is not yet a NIST standard, and
the final FN-DSA may be incompatible: accounts can migrate to a new key.

## For an auditor, in order of what matters

| Files | What to check |
|---|---|
| `programs/guard/src/rules.rs`, then `lib.rs` and `tokens.rs` | The vault's rules, and how it reads accounts and moves SOL and tokens |
| `lib/programs.ts`, `lib/programs.json`, `app/settings/programs/` | What the owner of the programs is shown, and signs, for an update |
| `lib/council.ts`, `components/council.tsx`, `scripts/council.ts` | The same for three wallets: what a proposal is taken for, and what an approval covers |
| `lib/expect.ts` | What a signature rests on, and that Solana checks it |
| `lib/vault-ops.ts`, `lib/vault-client.ts` | What vault requests sign, and the recovery file |
| `lib/vault.ts` | Key creation, PBKDF2 and AES-GCM use, backup parsing |
| `lib/passkey.ts` | The second, passkey-encrypted copy of the key |
| `lib/wallet.ts`, `lib/account.ts`, `lib/token.ts` | What is reviewed is what is signed; lost answers |
| `app/api/relay/route.ts`, `lib/budget.ts` | What the fee key can be made to sign or spend |
| `lib/outside.ts`, `app/api/nft/route.ts` | Where a stranger's link can lead the server |
| `lib/network.ts` | The one place that names a network and its addresses |
| `lib/effects.ts`, `lib/app-tx.ts`, `lib/app-client.ts`, `app/connect/`, `public/connect.js`, `extension/` | What other sites can get signed, whether what is shown is all of it, and who the answer goes to |
| `android/src/main/java/`, `lib/phone.ts` | The same on a phone: who is asking, and that nobody else can speak for them |
| `public/sign-in.mjs`, `lib/sign-in.ts` | What a sign-in note proves, and to whom |
| `scripts/guardian.ts`, `scripts/pledge.ts`, `scripts/hand-in.sh`, `scripts/devnet-keys.mjs` | Upgrade authority, handing it over, and key derivation |
| `scripts/watch.ts` | What it would miss |
| `scripts/build-programs.sh`, `.github/workflows/` | Build integrity, where secrets go |
| `proxy.ts`, `next.config.mjs` | Script injection and headers |
| `lib/vector/` | Unchanged from upstream but for addresses and imports |

| Tests | What they try |
|---|---|
| `tests/falcon-vault.ts`, `tests/attacks.ts`, `tests/guard.ts`, `tests/tokens.ts` | The programs, and attacks on them |
| `tests/substitution.ts` | The vault's instructions with every account swapped for every other, one at a time and several at once |
| `tests/lies.ts` | A node that lies about everything a signature rests on |
| `tests/proposals.ts` | Proposals that want to pass for something else, to go unseen, or to keep everybody from seeing: each byte changed, and thousands at once |
| `tests/council.ts`, `tests/together.mjs` | Three wallets that decide together, on both versions of Squads and in the app: updates, one that is stopped, a lost wallet, and whoever has one wallet, GitHub's key, or the node |
| `tests/upgrade.ts` | Updates approved by a wallet, a wrong one replaced, and a vault that goes on through all of it |
| `tests/second-opinion.ts` | Talon's Falcon-512 against the C code of Falcon's designers, both ways |
| `tests/vault.ts` | A key's files when they are damaged, or saving is interrupted at any point |
| `tests/effects.ts`, `tests/hostile.ts` | Transactions from sites that hide something, or wait until nobody looks, on Solana |
| `tests/cheats.ts` | The same against a model of Solana: every trick that we know of, and thousands of programs that do anything at random |
| `tests/outside.ts` | Links that lead inside |
| `tests/budget.ts`, `tests/purse.ts` | Two servers that spend from one key, and somebody who wants to drain it |
| `tests/app.mjs`, `tests/safari.mjs` | The app in a browser |
| `tests/extension.mjs`, `android/connect.mjs`, `tests/sign-in.mjs` | The extension, the phone, and sign-in notes, with sites and apps that lie |
| `tests/source.ts` | That nothing in the source turns text into markup or code |

They run on a private copy of Solana. The programs' own, but for `upgrade.ts`, `lies.ts`, `council.ts` and `substitution.ts`, also run on
live devnet after a deploy.

## Found and fixed

- Tests ran third-party code where the upgrade key could be read. They have their own key now.
- A lost connection after signing looked like a failure, inviting a second payment.
- Opening and closing wallets could farm their deposits from the relayer. Owners' SOL pays them now.
- Spam could spend the relayer's SOL on fees. Each signed transaction now repays its fee, and the free ones share an hourly budget.
- An ordinary key could replace the programs. Only a Falcon key can now, and a deploy no longer lends
  one its power for the minutes that an upload takes.
- Another site could hand the vault program to a program of its own, which could then call it as the wallet,
  within the vault's daily limit. The browser and the relayer refuse that now.
- The lock workflow didn't compare the live programs with their source.
- SOL that somebody sent to a vault's account for wrapped SOL, as plain SOL, wasn't counted. If that account was empty otherwise,
  closing it gave that SOL to the vault's owner at once, past the limit and the wait. It is counted first now.
- The preview of a site's transaction read its first 40 accounts only. With enough accounts in front, a transfer of
  all of a wallet's tokens was shown as costing nothing but the fee. It did work, in a test. So did swapping one
  delegate for another unseen, taking over stake accounts, and closing a token account with its deposit to someone else.
- A program could behave in the preview and steal afterwards. What was shown is signed as well now. The first versions of
  that, which were never live, had ways around it: worthless tokens in the place of real ones, somebody else let in to
  spend or to close, an account opened for later, a twentieth of what only moved between the wallet's own accounts, and SOL
  left at its second address. `tests/cheats.ts` tries them all, and fails if one of those mistakes is put back.
- The server that fetches NFT pictures checked the name in a link, not where that name leads.
- The budget for free transactions was counted on each server alone, and there was no end to what failed ones could cost.
  Both are read from Solana now.
- Talon believed the node that it reads from. One that lied could have had the programs' owner put any program live, which
  Talon had said was the expected one "byte for byte". And it could have sent a deposit for a vault to somebody else, had
  a new recovery key signed along with a new limit, or a thousand times as many tokens as were typed. What a signature
  rests on is part of it now, and Solana refuses if it isn't so.
- A payment was signed before Talon showed what it would do. So whoever was asked that could have sent it while its owner
  was still reading, or after they had cancelled. It is signed when they say so, and not before.
- A payment that was said to have failed, and hadn't, could be made twice.
- Switching to another wallet, or adding one, could lose the one that was in use, if the page was closed between
  two writes. And a record that Talon couldn't read was written over. It is put aside now.
- The site's host could add a script of its own to the page (Vercel's toolbar, for people who sign in there).
- The browser extension was released from a folder that other people's code had run beside. It is packed apart now.
- Smaller: weak passwords, ambiguous amounts, sends to non-wallet accounts, two tabs
  creating a wallet at once, unpinned GitHub Actions, inline scripts allowed by the CSP.

## Before any real money

An independent audit of this code; Vector's finished audit and its final release deployed;
the signing code shipped as a signed app or extension rather than a web page. All of it, in order,
is in [docs/MAINNET.md](docs/MAINNET.md).
