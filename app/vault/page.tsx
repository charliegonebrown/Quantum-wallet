"use client";
import { useState } from "react";
import { Big } from "@/components/balance-card";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { isCollectible } from "@/components/token-row";
import { Btn, Coin, Fault, Icon, Loading, Notice, Screen, Sheet, span, useNow } from "@/components/ui";
import { useSteps } from "@/lib/back";
import { leftToday } from "@/lib/guard";
import { useHidden } from "@/lib/hidden";
import { DOTS, usePrivate } from "@/lib/private";
import { brief, formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { actOnVault, finishWaiting, useVaults, type FoundVault, type VaultToken } from "@/lib/vault-client";
import { short } from "@/lib/wallet";
import { Deposit, Rules, Spend } from "./forms";
import { Lost, Rows, message, nameOf, pause, rulesOf, waitsIn } from "./parts";
import { Recover } from "./recover";
import { SetUp, type SetUpStep } from "./set-up";

export default function Page() { return <Gate>{(wallet) => <Vaults key={wallet.address} wallet={wallet} />}</Gate>; }
const FORMS = { deposit: Deposit, spend: Spend, rules: Rules };
type Form = keyof typeof FORMS;
/** A form, or the list of tokens open over it, or one token's sheet over the vault. */
type Step = "home" | "token" | SetUpStep | Form | `${Form}/pick`;
function Vaults({ wallet }: { wallet: Stored }) {
  const { step, go, back, home } = useSteps<Step>("home");
  const { value, error, refresh } = useVaults(wallet.address); const [at, setAt] = useState(0); const [note, setNote] = useState(""); const [asset, setAsset] = useState("");
  const vault = value?.[at] ?? value?.[0];
  const done = async (text: string) => { setNote(text); if (step !== "home") home(); await pause(1500); await refresh(); };
  if (step === "recover") return <Recover wallet={wallet} leave={() => { home(); void refresh(); }} />;
  if (value && !vault) return <SetUp wallet={wallet} step={step} go={go} back={back} done={async () => { await refresh(); home(); }} />;
  const [name, picking] = step.split("/") as [Form, string?], Form = FORMS[name];
  if (vault && Form) return <Form wallet={wallet} vault={vault} asset={asset} setAsset={setAsset} picking={!!picking} pick={() => go(`${name}/pick`)} back={back} home={home} done={done} />;
  const open = (to: Form | "token", mint = "", instead = false) => { setNote(""); setAsset(mint); go(to, instead); };
  const token = step === "token" && vault?.tokens.find((t) => t.mint === asset);
  return (
    <Screen title="Vault" back="/">
      {(value?.length ?? 0) > 1 && <div className="mb-3 flex gap-2">{value!.map((v, i) => <button key={v.address} type="button" aria-pressed={v === vault} onClick={() => setAt(i)} className={`min-h-9 rounded-full px-4 font-mono text-sm ${v === vault ? "bg-bone text-ink" : "bg-panel"}`}>{short(v.address)}</button>)}</div>}
      {vault ? <Manage wallet={wallet} vault={vault} note={note} open={open} done={done} /> : error ? <p className="text-mute">{error}</p> : <Loading rows={2} label="Looking for your vault" />}
      {vault && token && <TokenSheet vault={vault} token={token} open={(to) => open(to, token.mint, true)} close={back} />}
      <Lost onClick={() => go("recover")} />
    </Screen>
  );
}

type Open = (to: Form | "token", mint?: string) => void;
function Manage({ wallet, vault, note, open, done }: { wallet: Stored; vault: FoundVault; note: string; open: Open; done: (note: string) => Promise<void> }) {
  const now = useNow(), left = leftToday(vault, now), lit = vault.limit ? Math.ceil(Number((left * 20n) / vault.limit)) : 0, hidden = useHidden(), hide = usePrivate();
  const tokens = vault.tokens.filter((t) => t.pocket?.waiting || !hidden.includes(t.mint)), waits = waitsIn(vault);
  return (<>
    <section className="card rounded-[28px] p-5">
      <p className="mb-2 text-sm text-silver">In your vault</p><Big units={BigInt(vault.balance)} />
      {/* What is left of today's limit, as twenty dots. */}
      <div aria-hidden className="mt-6 flex justify-between">{Array.from({ length: 20 }, (_, i) => <span key={i} className={`h-2 w-2 rounded-full ${i < lit ? "bg-bone" : "bg-bone/15"}`} />)}</div>
      <p className="mt-3 flex justify-between text-sm"><span className="text-silver">Left to spend today</span><span>{formatUnits(left, 9)} of {formatUnits(vault.limit, 9)} SOL</span></p>
    </section>
    {vault.frozen && <div className="mt-3"><Notice>This vault is frozen. Only its recovery file can unfreeze it.</Notice></div>}
    {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}
    {waits.map((wait) => <WaitingCard key={wait.id} wallet={wallet} vault={vault} wait={wait} now={now} done={done} />)}
    {waits.length > 0 && <p className="mt-3 px-1 text-sm text-warn">Didn&apos;t ask for {waits.length > 1 ? "one of these" : "this"}? Cancel it, then use your recovery file.</p>}
    <nav aria-label="Vault actions" className="my-3 grid grid-cols-3 gap-2">{([["deposit", "receive", "Deposit"], ["spend", "send", "Send out"], ["rules", "clock", "Rules"]] as const).map(([to, icon, text]) => <button key={to} type="button" onClick={() => open(to)} disabled={vault.frozen && to !== "deposit"} className="flex flex-col items-center gap-2 rounded-[22px] bg-panel pb-3 pt-4 text-sm font-medium active:bg-raised disabled:opacity-35"><Icon n={icon} s={22} />{text}</button>)}</nav>
    {tokens.length > 0 && <section aria-label="Tokens in your vault" className="mb-2">{tokens.map((t) => {
      const rules = rulesOf(t);
      return <button key={t.mint} type="button" onClick={() => open("token", t.mint)} className="flex w-full items-center gap-3 py-3 text-left"><Coin mint={t.mint} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{nameOf(t)}</span><span className="block truncate text-sm text-mute">{!t.known && !isCollectible(t) ? "Unverified. Could be a scam." : rules.limit ? `${brief(leftToday(rules, now), t.decimals)} left to spend today` : `Waits ${span(vault.delay)}`}</span></span><span className="shrink-0 font-medium">{hide ? DOTS : brief(t.amount, t.decimals)}{t.known && <span className="font-normal text-mute"> {t.symbol}</span>}</span></button>;
    })}</section>}
    <Rows rows={[["A day's limit ends", "24 hours after its first payment"], ["Anything bigger waits", span(vault.delay)], ["Recovery key", <span key="r" className="font-mono text-sm">{short(vault.recovery)}</span>]]} />
  </>);
}

/** One token in the vault: how much, what can go now, and what to do with it. */
function TokenSheet({ vault, token, open, close }: { vault: FoundVault; token: VaultToken; open: (to: Form) => void; close: () => void }) {
  const now = useNow(), hide = usePrivate(), rules = rulesOf(token), left = leftToday(rules, now), one = isCollectible(token);
  return (
    <Sheet title={nameOf(token)} close={close}>
      <div className="space-y-4 pb-2">
        <div className="flex items-center gap-3"><Coin mint={token.mint} size={48} /><p className="min-w-0 break-all font-display text-[32px] font-semibold leading-tight">{hide ? DOTS : formatUnits(token.amount, token.decimals)} <span className="text-lg text-silver">{token.symbol}</span></p></div>
        {!token.known && !one && <Notice>This token is unverified. Anyone can make one and call it anything.</Notice>}
        <p className="text-silver">{vault.frozen ? "The vault is frozen, so none of it can leave." : rules.limit ? `${formatUnits(left, token.decimals)} of ${formatUnits(rules.limit, token.decimals)} left to spend today. Anything bigger waits ${span(vault.delay)}.` : one ? `It waits ${span(vault.delay)} before it leaves.` : `All of it waits ${span(vault.delay)} before it leaves. Set a daily limit to send small amounts at once.`}</p>
        <div className={one ? "" : "grid grid-cols-2 gap-2"}>{!one && <Btn kind="ghost" disabled={vault.frozen} onClick={() => open("rules")}>Daily limit</Btn>}<Btn disabled={vault.frozen || !token.amount} onClick={() => open("spend")}>Send out</Btn></div>
      </div>
    </Sheet>
  );
}

function WaitingCard({ wallet, vault, wait, now, done }: { wallet: Stored; vault: FoundVault; wait: ReturnType<typeof waitsIn>[number]; now: number; done: (note: string) => Promise<void> }) {
  const [cancel, setCancel] = useState(false); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  // Solana's clock can run a little behind this phone's.
  const left = wait.ready + 5 - now;
  const finish = async () => { setBusy(true); setFail(""); try { await finishWaiting(vault, wait.token); await done("Done."); } catch (e) { setFail(message(e)); } setBusy(false); };
  return (
    <section aria-label="Waiting" className="mt-3 rounded-[24px] border border-raised p-5">
      <p className="flex justify-between text-sm text-mute"><span>Waiting</span><span role="timer">{left <= 0 ? "Ready" : left < 100 ? `${Math.ceil(left)} s left` : `${span(left)} left`}</span></p>
      <p className="mt-1 text-lg font-medium">{wait.what}</p>
      {wait.short && <p className="mt-2 text-sm text-warn">The vault holds less than this now.</p>}
      <Fault>{fail}</Fault>
      <div className="mt-4">{cancel ? <Sign wallet={wallet} label="Cancel this request" back={() => setCancel(false)} act={async (open) => { await actOnVault(wait.cancel, [{ vault: wallet, open }]); await done("Cancelled."); }} />
        : <div className="grid grid-cols-2 gap-2"><Btn kind="ghost" disabled={busy} onClick={() => setCancel(true)}>Cancel</Btn><Btn disabled={busy || left > 0 || vault.frozen || wait.short} onClick={finish}>{busy ? "Working…" : "Finish"}</Btn></div>}</div>
    </section>
  );
}
