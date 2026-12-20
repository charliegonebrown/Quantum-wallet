"use client";
import { useEffect, useState } from "react";
import { FilePick, saveFile } from "@/components/file-pick";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { AddressBlock, Btn, Field, Header, Icon, Notice, span } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { minimumTo, vaultAt } from "@/lib/chain";
import { useContacts } from "@/lib/contacts";
import { leftToday } from "@/lib/guard";
import { formatUnits, parseUnits } from "@/lib/units";
import { unlock, weakness, type Stored } from "@/lib/vault";
import { activateRecovery, actOnVault, createRecovery, finishWaiting, openRecovery, openVault, recoveryText, useVaults, vaultCost, type FoundVault, type Recovery } from "@/lib/vault-client";
import { quote, short, signAndSend, sol, useWalletState } from "@/lib/wallet";

const DELAYS = [[60, "1 min (test)"], [3600, "1 hour"], [86400, "1 day"], [259200, "3 days"]] as const;
const message = (e: unknown) => (e as Error).message;
const amountOf = (text: string) => parseUnits(text, 9);
const useNow = () => { const [now, setNow] = useState(() => Date.now() / 1000); useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []); return now; };
const box = "rounded-[28px] bg-panel p-5";
const Big = ({ children }: { children: React.ReactNode }) => <h2 className="font-display text-3xl font-semibold leading-tight">{children}</h2>;
const Waits = ({ value, onChange }: { value: number; onChange: (v: number) => void }) => (
  <div role="group" aria-label="Waiting period" className="flex flex-wrap gap-2">{DELAYS.map(([v, text]) => <button key={v} aria-pressed={v === value} onClick={() => onChange(v)} className={`rounded-full px-4 py-2.5 text-sm font-semibold ${v === value ? "bg-bone text-ink" : "bg-panel text-silver"}`}>{text}</button>)}</div>
);

export default function Page() {
  return <Gate>{(wallet) => <main><Header title="Vault" back /><div className="px-5"><Screen wallet={wallet} /></div></main>}</Gate>;
}
function Screen({ wallet }: { wallet: Stored }) {
  const { value, error, refresh } = useVaults(wallet.address); const [pick, setPick] = useState(0); const [recover, setRecover] = useState(false);
  if (recover) return <Recover wallet={wallet} back={() => { setRecover(false); void refresh(); }} />;
  const vault = value?.[pick] ?? value?.[0];
  return (<>
    {(value?.length ?? 0) > 1 && <div className="mb-3 flex gap-2">{value!.map((v, i) => <button key={v.address} aria-pressed={v === vault} onClick={() => setPick(i)} className={`rounded-full px-4 py-2 font-mono text-sm ${v === vault ? "bg-bone text-ink" : "bg-panel"}`}>{short(v.address)}</button>)}</div>}
    {!value ? <p className="text-mute">{error || "Looking for your vault…"}</p> : vault ? <Manage key={vault.address} wallet={wallet} vault={vault} refresh={refresh} /> : <Setup wallet={wallet} done={refresh} />}
    <button onClick={() => setRecover(true)} className="mt-6 w-full py-3 text-sm text-silver">Phone lost or stolen? Use a recovery file</button>
  </>);
}

function Setup({ wallet, done }: { wallet: Stored; done: () => void }) {
  const [step, setStep] = useState<"intro" | "rules" | "key" | "sign">("intro"); const [limit, setLimit] = useState(""); const [delay, setDelay] = useState(86400);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [recovery, setRecovery] = useState<Recovery | null>(null); const [file, setFile] = useState({ text: "", name: "" }); const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [cost, setCost] = useState(0); const state = useWalletState(wallet.address);
  useEffect(() => { vaultCost().then((c) => setCost(c.total), () => {}); }, []);
  const amount = amountOf(limit);
  const run = async (work: () => Promise<void>) => { setBusy(true); setFail(""); await new Promise((r) => setTimeout(r, 60)); try { await work(); } catch (e) { setFail(message(e)); } setBusy(false); };
  if (step === "intro") return (<>
    <Big>Savings a thief can&apos;t empty</Big>
    <p className="mb-6 mt-3 text-mute">Keep spending money in your wallet and the rest here. Solana enforces these rules, even against someone who has your key.</p>
    <ul className={`divide-y divide-line ${box} py-1`}>{[["send", "A daily limit", "Small amounts go out at once."], ["clock", "A waiting period", "Anything bigger waits, and you can cancel it."], ["key", "A recovery file", "Freezes the vault and moves it to a new wallet."]].map(([icon, title, text]) => <li key={title} className="flex items-center gap-3 py-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-raised"><Icon n={icon} /></span><span><span className="block text-[15px] font-medium">{title}</span><span className="block text-sm text-mute">{text}</span></span></li>)}</ul>
    {state.value && !state.value.active && <p className="mt-4 text-sm text-warn">Activate your wallet first, from the home screen.</p>}
    <div className="mt-6"><Btn disabled={!state.value?.active} onClick={() => setStep("rules")}>Set up a vault</Btn></div>
  </>);
  if (step === "rules") return (<>
    <Big>Choose your rules</Big>
    <div className="mt-6 space-y-6"><Field label="Daily limit in SOL" inputMode="decimal" placeholder="0.5" value={limit} onChange={(e) => setLimit(e.target.value)} />
      <div><p className="mb-2 text-sm text-mute">Anything bigger waits</p><Waits value={delay} onChange={setDelay} /></div></div>
    {limit && amount === null && <p role="alert" className="mt-3 text-sm text-warn">Enter an amount in SOL.</p>}
    <p className="mt-5 text-sm text-mute">Pick a wait long enough for you to notice a theft. You can change both later.</p>
    <div className="mt-6 space-y-2"><Btn disabled={!amount} onClick={() => setStep("key")}>Continue</Btn><Btn kind="ghost" onClick={() => setStep("intro")}>Back</Btn></div>
  </>);
  if (step === "key") return (<>
    <Big>{recovery ? "Test your recovery file" : "Make your recovery file"}</Big>
    <p className="mb-6 mt-3 text-mute">{recovery ? "Choose the file you just saved and enter its password. Then keep it somewhere away from this phone." : "It's a second key for emergencies. Use a different password from your wallet's, and never keep the file on this phone."}</p>
    {!recovery ? <div className="space-y-4"><Field label="Recovery password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /><Field label="Confirm recovery password" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      : <div className="space-y-4"><FilePick label="Recovery file" name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Recovery password" type="password" autoComplete="off" value={again} onChange={(e) => setAgain(e.target.value)} /></div>}
    {(fail || (pw && weakness(pw)) || (pw2 && pw !== pw2)) && <p role="alert" className="mt-3 text-sm text-warn">{fail || weakness(pw) || "Passwords don't match."}</p>}
    <div className="mt-6 space-y-2">
      {!recovery ? <Btn disabled={busy || !pw || !!weakness(pw) || pw !== pw2} onClick={() => run(async () => { const made = await createRecovery(wallet, pw); saveFile(recoveryText(made), `talon-recovery-${made.vault.slice(0, 6)}.json`); setRecovery(made); setPw(""); setPw2(""); })}>{busy ? "Making your key…" : "Make and save recovery file"}</Btn>
        : <><Btn disabled={busy || !file.name || !again} onClick={() => run(async () => { const opened = await openRecovery(file.text, again); if (opened.key.address !== recovery.key.address) throw new Error("That's a different recovery file. Choose the one you just saved."); setAgain(""); setStep("sign"); })}>{busy ? "Opening…" : "Test recovery file"}</Btn><Btn kind="ghost" onClick={() => saveFile(recoveryText(recovery), `talon-recovery-${recovery.vault.slice(0, 6)}.json`)}>Save the file again</Btn></>}
      <Btn kind="ghost" disabled={busy} onClick={() => { setRecovery(null); setFile({ text: "", name: "" }); setFail(""); setStep("rules"); }}>Back</Btn></div>
  </>);
  return (<>
    <Big>Open your vault</Big>
    <dl className={`my-6 divide-y divide-line ${box} py-1 text-[15px]`}>{[["Daily limit", `${formatUnits(amount!, 9)} SOL`], ["Anything bigger waits", span(delay)], ["Solana keeps as deposit", `${sol(cost)} SOL`]].map(([k, v]) => <div key={k} className="flex justify-between py-4"><dt className="text-mute">{k}</dt><dd>{v}</dd></div>)}</dl>
    <Sign wallet={wallet} label="Open vault" back={() => setStep("rules")} act={async (open) => { await openVault(wallet, recovery!, amount!, delay, open); done(); }} />
  </>);
}

function Manage({ wallet, vault, refresh }: { wallet: Stored; vault: FoundVault; refresh: () => Promise<void> }) {
  const now = useNow(); const [view, setView] = useState<"" | "deposit" | "spend" | "rules">(""); const [note, setNote] = useState("");
  const left = leftToday(vault, now), share = vault.limit ? Number((left * 1000n) / vault.limit) / 10 : 0;
  const done = async (text: string) => { setNote(text); setView(""); await new Promise((r) => setTimeout(r, 1500)); await refresh(); };
  return (<>
    <section className="rounded-[32px] card p-5">
      <p className="text-sm font-medium">In your vault</p>
      <p className="mt-1 break-all font-display text-5xl font-semibold leading-tight">{sol(vault.balance)}<span className="ml-2 text-xl">SOL</span></p>
      <div className="mt-5 flex justify-between text-sm"><span className="text-silver">Left to spend today</span><span>{formatUnits(left, 9)} of {formatUnits(vault.limit, 9)} SOL</span></div>
      <div className="mt-2 h-1.5 rounded-full bg-bone/15"><div className="h-1.5 rounded-full bg-bone" style={{ width: `${share}%` }} /></div>
    </section>
    {vault.frozen && <div className="mt-3"><Notice>This vault is frozen. Only its recovery file can unfreeze it.</Notice></div>}
    {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}
    {vault.waiting && <WaitingCard wallet={wallet} vault={vault} now={now} done={done} />}
    {!view && <nav aria-label="Vault actions" className="mt-3 grid grid-cols-3 rounded-[32px] bg-panel px-2 py-5">{([["deposit", "receive", "Deposit"], ["spend", "send", "Send out"], ["rules", "clock", "Rules"]] as const).map(([to, icon, text]) => <button key={to} onClick={() => { setNote(""); setView(to); }} disabled={vault.frozen && to !== "deposit"} className="flex flex-col items-center gap-2 text-[13px] font-medium disabled:opacity-35"><span className="grid h-12 w-12 place-items-center rounded-full bg-raised"><Icon n={icon} /></span>{text}</button>)}</nav>}
    {view === "deposit" && <Deposit wallet={wallet} vault={vault} back={() => setView("")} done={done} />}
    {view === "spend" && <Spend wallet={wallet} vault={vault} left={left} back={() => setView("")} done={done} />}
    {view === "rules" && <Rules wallet={wallet} vault={vault} back={() => setView("")} done={done} />}
    {!view && <dl className={`mt-3 divide-y divide-line ${box} py-1 text-[15px]`}><div className="flex justify-between py-4"><dt className="text-mute">Anything bigger waits</dt><dd>{span(vault.delay)}</dd></div><div className="flex justify-between py-4"><dt className="text-mute">Recovery key</dt><dd className="font-mono text-sm">{short(vault.recovery)}</dd></div></dl>}
  </>);
}

type Part = { wallet: Stored; vault: FoundVault; back: () => void; done: (note: string) => Promise<void> };
function Deposit({ wallet, vault, back, done }: Part) {
  const [text, setText] = useState(""); const amount = amountOf(text); const state = useWalletState(wallet.address);
  return <section className={`mt-3 space-y-4 ${box}`}><h2 className="font-display text-lg font-semibold">Deposit from your wallet</h2>
    <Field label={`Amount in SOL${state.value ? ` (you have ${sol(state.value.spendable)})` : ""}`} inputMode="decimal" placeholder="0" value={text} onChange={(e) => setText(e.target.value)} />
    <Sign wallet={wallet} label="Deposit" disabled={!amount} back={back} act={async (open) => { await signAndSend(wallet, await quote(wallet, vault.address, amount!), open); await done(`${formatUnits(amount!, 9)} SOL is on its way to your vault.`); }} /></section>;
}

function Spend({ wallet, vault, left, back, done }: Part & { left: bigint }) {
  const [text, setText] = useState(""); const [to, setTo] = useState(""); const contacts = useContacts(); const amount = amountOf(text), later = !!amount && amount > left;
  const err = text && amount === null ? "Enter an amount in SOL." : amount && amount > BigInt(vault.balance) ? "That's more than the vault holds." : to && !isAddress(to) ? "Enter a valid Solana address." : to === vault.address ? "That's the vault itself." : later && vault.waiting ? "That's over today's limit, and something is waiting already." : "";
  return <section className={`mt-3 space-y-4 ${box}`}><h2 className="font-display text-lg font-semibold">Send out of the vault</h2>
    <Field label="Amount in SOL" inputMode="decimal" placeholder="0" value={text} onChange={(e) => setText(e.target.value)} />
    <Field label="Recipient" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Paste a Solana address" spellCheck={false} autoCapitalize="none" autoComplete="off" />
    <div className="flex gap-2 overflow-x-auto">{[{ name: "My wallet", address: wallet.address }, ...contacts].map((c) => <button key={c.address} aria-pressed={to === c.address} onClick={() => setTo(c.address)} className={`shrink-0 rounded-full px-4 py-2 text-sm ${to === c.address ? "bg-bone text-ink" : "bg-raised"}`}>{c.name}</button>)}</div>
    {err && <p role="alert" className="text-sm text-warn">{err}</p>}
    {!err && amount && isAddress(to) ? <><div className="rounded-2xl bg-ink p-4"><AddressBlock address={to} /></div><p className="text-sm text-mute">{later ? `This is over today's limit, so it waits ${span(vault.delay)}. You can cancel it until then.` : "Within today's limit, so it goes out now."}</p></> : null}
    <Sign wallet={wallet} label={later ? "Ask to send" : "Send now"} disabled={!amount || !isAddress(to) || !!err} back={back} act={async (open) => {
      const least = await minimumTo(to); if (amount! < BigInt(least)) throw new Error(`That address is new, so it needs at least ${sol(least)} SOL.`);
      await actOnVault({ type: later ? "requestTransfer" : "spend", vault: vault.address, to, amount: amount!.toString() }, [{ vault: wallet, open }]);
      await done(later ? "Asked. It can go out once the wait is over." : `${formatUnits(amount!, 9)} SOL sent from your vault.`);
    }} /></section>;
}

function Rules({ wallet, vault, back, done }: Part) {
  const [text, setText] = useState(formatUnits(vault.limit, 9).replace(/\s/g, "")); const [delay, setDelay] = useState(vault.delay); const limit = amountOf(text);
  const same = limit === vault.limit && delay === vault.delay, now = limit !== null && limit < vault.limit && delay === vault.delay;
  return <section className={`mt-3 space-y-4 ${box}`}><h2 className="font-display text-lg font-semibold">Change the rules</h2>
    <Field label="Daily limit in SOL" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /><Waits value={delay} onChange={setDelay} />
    <p className="text-sm text-mute">{same ? "Lowering the limit is immediate. Anything else waits, so a thief can't loosen your rules." : now ? "Lower limit: this takes effect now." : vault.waiting ? "Something is waiting already. Finish or cancel it first." : `This waits ${span(vault.delay)} before it takes effect.`}</p>
    <Sign wallet={wallet} label="Change rules" disabled={limit === null || same || (!now && !!vault.waiting)} back={back} act={async (open) => { await actOnVault({ type: "requestSettings", vault: vault.address, limit: limit!.toString(), delay, recovery: vault.recovery }, [{ vault: wallet, open }]); await done(now ? "Your new limit is on." : "Asked. The new rules start once the wait is over."); }} /></section>;
}

const describe = (vault: FoundVault) => { const w = vault.waiting!; return w.kind === "transfer" ? `${formatUnits(w.amount, 9)} SOL to ${short(w.to)}` : `New rules: ${formatUnits(w.limit, 9)} SOL a day, ${span(w.delay)} wait${w.recovery !== vault.recovery ? ", and a different recovery key" : ""}`; };
function WaitingCard({ wallet, vault, now, done }: { wallet: Stored; vault: FoundVault; now: number; done: Part["done"] }) {
  const waiting = vault.waiting!; const [cancel, setCancel] = useState(false); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  // Solana's clock can run a little behind this phone's.
  const wait = waiting.ready + 5 - now, left = waiting.kind === "transfer" && waiting.amount > BigInt(vault.balance);
  const finish = async () => { setBusy(true); setFail(""); try { await finishWaiting(vault.address, waiting.kind === "transfer" ? waiting.to : vault.address, waiting.id); await done("Done."); } catch (e) { setFail(message(e)); } setBusy(false); };
  return (
    <section aria-label="Waiting" className="mt-3 rounded-[28px] border border-line p-5">
      <p className="flex justify-between text-sm text-mute"><span>Waiting</span><span role="timer">{wait > 0 ? `${span(wait)} left` : "Ready"}</span></p>
      <p className="mt-1 text-[17px] font-medium">{describe(vault)}</p>
      <p className="mt-2 text-sm text-warn">Didn&apos;t ask for this? Cancel it, then use your recovery file.</p>
      {left && <p className="mt-2 text-sm text-warn">The vault holds less than this now.</p>}
      {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
      <div className="mt-4">{cancel ? <Sign wallet={wallet} label="Cancel this request" back={() => setCancel(false)} act={async (open) => { await actOnVault({ type: "cancel", vault: vault.address, id: waiting.id.toString() }, [{ vault: wallet, open }]); await done("Cancelled."); }} />
        : <div className="grid grid-cols-2 gap-2"><Btn kind="ghost" disabled={busy} onClick={() => setCancel(true)}>Cancel</Btn><Btn disabled={busy || wait > 0 || vault.frozen || left} onClick={finish}>{busy ? "Working…" : "Finish"}</Btn></div>}</div>
    </section>
  );
}

function Recover({ wallet, back }: { wallet: Stored; back: () => void }) {
  const [file, setFile] = useState({ text: "", name: "" }); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [note, setNote] = useState("");
  const [recovery, setRecovery] = useState<Recovery | null>(null); const [vault, setVault] = useState<FoundVault | null>(null); const [move, setMove] = useState(false); const mine = useWalletState(wallet.address);
  const run = async (work: () => Promise<void>) => { setBusy(true); setFail(""); setNote(""); await new Promise((r) => setTimeout(r, 60)); try { await work(); } catch (e) { setFail(message(e)); } setBusy(false); };
  const load = async (r: Recovery) => { const v = await vaultAt(r.vault); if (!v) throw new Error("There's no vault at the address in this file."); if (v.recovery !== r.key.address) throw new Error("This file is no longer the vault's recovery key."); setVault(v); };
  const holder = () => ({ vault: recovery!.key, open: () => unlock(recovery!.key, pw) });
  const act = (op: Parameters<typeof actOnVault>[0], text: string) => run(async () => { await actOnVault(op, [holder()]); await new Promise((r) => setTimeout(r, 1500)); await load(recovery!); setNote(text); });
  if (!recovery || !vault) return (<>
    <Big>Use your recovery file</Big><p className="mb-6 mt-3 text-mute">It can freeze the vault, cancel what&apos;s waiting, and move the vault to this wallet.</p>
    <div className="space-y-4"><FilePick label="Recovery file" name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Recovery password" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
    {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
    <div className="mt-6 space-y-2"><Btn disabled={busy || !file.name || !pw} onClick={() => run(async () => { const r = await openRecovery(file.text, pw); await load(r); await activateRecovery(r.key); setRecovery(r); })}>{busy ? "Opening…" : "Open recovery file"}</Btn><Btn kind="ghost" disabled={busy} onClick={back}>Back</Btn></div>
  </>);
  const ours = vault.owner === wallet.address;
  return (<>
    <section className="rounded-[32px] card p-5"><p className="text-sm font-medium">Vault {short(vault.address)}</p><p className="mt-1 font-display text-5xl font-semibold leading-tight">{sol(vault.balance)}<span className="ml-2 text-xl">SOL</span></p><p className="mt-3 text-sm text-silver">{vault.frozen ? "Frozen. Nothing can leave it." : "Not frozen."} {ours ? "It belongs to this wallet." : `It belongs to ${short(vault.owner)}.`}</p></section>
    {vault.waiting && <div className="mt-3"><Notice>Waiting: {describe(vault)}</Notice></div>}
    {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}{fail && <p role="alert" className="mt-4 px-1 text-sm text-warn">{fail}</p>}
    <div className="mt-4 space-y-2">
      {!vault.frozen && <Btn disabled={busy} onClick={() => act({ type: "freeze", vault: vault.address, frozen: true }, "Frozen. Nothing can leave the vault.")}>{busy ? "Working…" : "Freeze the vault now"}</Btn>}
      {vault.frozen && ours && <Btn disabled={busy} onClick={() => act({ type: "freeze", vault: vault.address, frozen: false }, "Unfrozen.")}>{busy ? "Working…" : "Unfreeze"}</Btn>}
      {!vault.frozen && vault.waiting && <Btn kind="ghost" disabled={busy} onClick={() => act({ type: "cancel", vault: vault.address, id: vault.waiting!.id.toString() }, "Cancelled.")}>Cancel what&apos;s waiting</Btn>}
      {!ours && !move && <Btn kind={vault.frozen ? "primary" : "ghost"} disabled={busy || !mine.value?.active} onClick={() => setMove(true)}>Move it to this wallet</Btn>}
      {!ours && mine.value && !mine.value.active && <p className="px-1 text-sm text-warn">Activate this wallet first, from the home screen.</p>}
      {!ours && move && <section className={`space-y-4 ${box}`}><p className="text-sm text-mute">The old wallet loses the vault at once. Only do this from a wallet the thief doesn&apos;t have.</p><Sign wallet={wallet} label="Move the vault here" back={() => setMove(false)} act={async (open) => { await actOnVault({ type: "recover", vault: vault.address }, [holder(), { vault: wallet, open }]); setMove(false); await new Promise((r) => setTimeout(r, 1500)); await load(recovery); setNote("The vault is yours in this wallet. Make sure this wallet is backed up."); }} /></section>}
      <Btn kind="ghost" disabled={busy} onClick={back}>Done</Btn>
    </div>
  </>);
}
