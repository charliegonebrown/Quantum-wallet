"use client";
/** Into a vault, out of it, and its rules: for SOL, and for each token in it. */
import { useState } from "react";
import { Sign } from "@/components/sign";
import { AssetField, TokenPicker } from "@/components/token-picker";
import { isCollectible } from "@/components/token-row";
import { AddressBlock, Avatar, Fault, Field, Notice, Screen, span } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { minimumTo, type Token } from "@/lib/chain";
import { useContacts } from "@/lib/contacts";
import { isVaultOf, leftToday, rulesAre } from "@/lib/guard";
import { useHidden } from "@/lib/hidden";
import { formatUnits, parseUnits, plainUnits } from "@/lib/units";
import { actOnVault, limitToken, sendToken } from "@/lib/vault-client";
import { quote, signAndSend, sol, useTokens, useWalletState } from "@/lib/wallet";
import { SOL, Waits, nameOf, rulesOf, useNow, type Part } from "./parts";

const Max = ({ onClick }: { onClick: () => void }) => <button type="button" onClick={onClick} className="min-h-11 px-3 text-sm font-semibold text-silver">Max</button>;
const Unverified = () => <div className="mt-3"><Notice>This token is unverified. Anyone can make one and call it anything.</Notice></div>;

/** Which of `tokens`, or SOL. Nothing to choose if there are none. */
function Choose({ label, tokens, sol: lamports, asset, setAsset, picking, pick, back }: Pick<Part, "asset" | "setAsset" | "picking" | "pick" | "back"> & { label: string; tokens: Token[]; sol?: bigint }) {
  const token = tokens.find((t) => t.mint === asset);
  if (!tokens.length) return null;
  return (<>
    <AssetField label={label} mint={asset} name={token ? nameOf(token) : "Solana"} open={pick} />
    {picking && <TokenPicker title={label} tokens={tokens} sol={lamports} asset={asset} pick={(mint) => { setAsset(mint); back(); }} close={back} />}
  </>);
}

export function Deposit({ wallet, vault, home, done, ...choice }: Part) {
  const [text, setText] = useState(""); const state = useWalletState(wallet.address), held = useTokens(wallet.address), hidden = useHidden();
  const tokens = vault.takesTokens ? (held.value ?? []).filter((t) => !hidden.includes(t.mint)) : [];
  const token = tokens.find((t) => t.mint === choice.asset), { symbol, decimals } = token ?? SOL;
  const amount = parseUnits(text, decimals), have = token ? token.amount : state.value && BigInt(state.value.sendable), over = !!amount && have !== undefined && amount > have;
  const waits = token && !vault.tokens.find((t) => t.mint === token.mint)?.pocket?.limit;
  return (
    <Screen title="Deposit" back={home}>
      <div className="space-y-5">
        <Choose label="What to deposit" tokens={tokens} sol={state.value && BigInt(state.value.sendable)} {...choice} setAsset={(mint) => { choice.setAsset(mint); setText(tokens.some((t) => t.mint === mint && isCollectible(t)) ? "1" : ""); }} />
        <Field label={`Amount in ${symbol}${have === undefined ? "" : ` (you have ${formatUnits(have, decimals)})`}`} inputMode="decimal" placeholder="0" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} side={have ? <Max onClick={() => setText(plainUnits(have, decimals))} /> : undefined} />
      </div>
      <Fault>{text && amount === null ? `Enter an amount in ${symbol}.` : over && "That's more than your balance."}</Fault>
      {token && !token.known && !isCollectible(token) && <Unverified />}
      <p className="mb-6 mt-4 text-sm text-mute">Goes from your wallet to your vault at once. A vault takes SOL and ordinary tokens like USDC. Token-2022 tokens would be stuck there. {token && isCollectible(token) ? `Taking it out again waits ${span(vault.delay)}.` : waits ? `Taking any of it out again waits ${span(vault.delay)}, unless you set a daily limit for it.` : "Taking it out again follows the vault's rules."}</p>
      <Sign wallet={wallet} label="Deposit" disabled={!amount || over} act={async (open) => { await signAndSend(wallet, await quote(wallet, vault.address, amount!, token, isVaultOf(vault.address, wallet.address)), open); await done(`${formatUnits(amount!, decimals)} ${symbol} is on its way to your vault.`); }} />
    </Screen>
  );
}

export function Spend({ wallet, vault, home, done, ...choice }: Part) {
  const token = vault.tokens.find((t) => t.mint === choice.asset), { symbol, decimals } = token ?? SOL, rules = token ? rulesOf(token) : vault;
  const [text, setText] = useState(token && isCollectible(token) ? "1" : ""); const [to, setTo] = useState(""); const contacts = useContacts(), left = leftToday(rules, useNow());
  const amount = parseUnits(text, decimals), has = token ? token.amount : BigInt(vault.balance), later = !!amount && amount > left;
  const err = text && amount === null ? `Enter an amount in ${symbol}.` : amount && amount > has ? "That's more than the vault holds." : to && !isAddress(to) ? "Enter a valid Solana address." : to === vault.address ? "That's the vault itself." : later && rules.waiting ? `${rules.limit ? "That's over today's limit, and something" : "Something"} is waiting already.` : "";
  return (
    <Screen title="Send out" back={home}>
      <div className="space-y-5">
        <Choose label="What to send" tokens={vault.tokens.filter((t) => t.amount > 0n)} sol={BigInt(vault.balance)} {...choice} setAsset={(mint) => { choice.setAsset(mint); setText(vault.tokens.some((t) => t.mint === mint && isCollectible(t)) ? "1" : ""); }} />
        <Field label={`Amount in ${symbol}`} inputMode="decimal" placeholder="0" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} side={has ? <Max onClick={() => setText(plainUnits(has, decimals))} /> : undefined} />
        <div><Field label="Recipient" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Paste a Solana address" spellCheck={false} autoCapitalize="none" autoComplete="off" />
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5">{[{ name: "My wallet", address: wallet.address }, ...contacts].map((c) => <button key={c.address} type="button" aria-pressed={to === c.address} onClick={() => setTo(c.address)} className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-sm font-medium ${to === c.address ? "bg-bone text-ink" : "bg-panel"}`}><Avatar address={c.address} size={30} />{c.name}</button>)}</div></div>
      </div>
      <Fault>{err}</Fault>
      {!err && amount && isAddress(to) ? <><div className="mt-5 rounded-2xl bg-panel p-4"><AddressBlock address={to} /></div><p className="mt-3 text-sm text-silver">{!later ? "Within today's limit, so it goes out now." : `${rules.limit ? "This is over today's limit, so it" : "This"} waits ${span(vault.delay)}. You can cancel it until then.`}</p></> : null}
      <div className="mt-6"><Sign wallet={wallet} label={later ? "Ask to send" : "Send now"} disabled={!amount || !isAddress(to) || !!err} act={async (open) => {
        // Refuses an address that isn't a wallet, where what is sent could be stuck.
        const least = await minimumTo(to), holder = { vault: wallet, open };
        if (token) await sendToken(vault, token, to, amount!, later, holder);
        else {
          if (amount! < BigInt(least)) throw new Error(`That address is new, so it needs at least ${sol(least)} SOL.`);
          await actOnVault({ type: later ? "requestTransfer" : "spend", vault: vault.address, to, amount: amount!.toString() }, [holder]);
        }
        await done(later ? "Asked. It can go out once the wait is over." : `${formatUnits(amount!, decimals)} ${symbol} sent from your vault.`);
      }} /></div>
    </Screen>
  );
}

export function Rules({ wallet, vault, home, done, ...choice }: Part) {
  const token = vault.tokens.find((t) => t.mint === choice.asset), { symbol, decimals } = token ?? SOL, rules = token ? rulesOf(token) : vault;
  const [text, setText] = useState(plainUnits(rules.limit, decimals)); const [delay, setDelay] = useState(vault.delay); const limit = parseUnits(text, decimals);
  const kept = !!token || delay === vault.delay, same = limit === rules.limit && kept, now = limit !== null && limit < rules.limit && kept;
  return (
    <Screen title="Change the rules" back={home}>
      <div className="space-y-6">
        <Choose label="Rules for" tokens={vault.tokens.filter((t) => !isCollectible(t))} {...choice} setAsset={(mint) => { const t = vault.tokens.find((x) => x.mint === mint); choice.setAsset(mint); setText(plainUnits(t ? rulesOf(t).limit : vault.limit, t?.decimals ?? 9)); }} />
        <Field label={`Daily limit in ${symbol}`} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        {!token && <div><p className="mb-2 text-sm text-mute">Anything bigger waits{vault.tokens.length ? ", for tokens too" : ""}</p><Waits value={delay} onChange={setDelay} /></div>}
      </div>
      <p className="mb-6 mt-5 text-sm text-silver">{same ? `${token && !rules.limit ? `All ${symbol} waits ${span(vault.delay)} now. ` : ""}Lowering the limit is immediate. Anything else waits, so a thief can't loosen your rules.` : now ? "Lower limit: this takes effect now." : rules.waiting ? "Something is waiting already. Finish or cancel it first." : `This waits ${span(vault.delay)} before it takes effect.`}</p>
      <Sign wallet={wallet} label="Change rules" disabled={limit === null || same || (!now && !!rules.waiting)} act={async (open) => {
        const holder = { vault: wallet, open };
        if (token) await limitToken(vault, token, limit!, holder);
        else await actOnVault({ type: "requestSettings", vault: vault.address, limit: limit!.toString(), delay, recovery: vault.recovery }, [holder], rulesAre(vault.address, vault));
        await done(now ? "Your new limit is on." : "Asked. The new rules start once the wait is over.");
      }} />
    </Screen>
  );
}
