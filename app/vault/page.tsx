"use client";
import { useEffect, useState } from "react";
import { Big } from "@/components/balance-card";
import { FilePick, saveFile } from "@/components/file-pick";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { AddressBlock, Avatar, Btn, Fault, Field, Icon, Loading, Notice, Screen, span } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { useSteps } from "@/lib/back";
import { minimumTo, vaultAt } from "@/lib/chain";
import { useContacts } from "@/lib/contacts";
import { leftToday } from "@/lib/guard";
import { formatUnits, parseUnits, plainUnits } from "@/lib/units";
import { unlock, weakness, type Stored } from "@/lib/vault";
import { activateRecovery, actOnVault, createRecovery, finishWaiting, openRecovery, openVault, recoveryText, useVaults, vaultCost, type FoundVault, type Recovery } from "@/lib/vault-client";
import { quote, short, signAndSend, sol, useWalletState } from "@/lib/wallet";

const DELAYS = [[60, "1 min (test)"], [3600, "1 hour"], [86400, "1 day"], [259200, "3 days"]] as const;
const message = (e: unknown) => (e as Error).message;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const useNow = () => { const [now, setNow] = useState(() => Date.now() / 1000); useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []); return now; };
const Waits = ({ value, onChange }: { value: number; onChange: (v: number) => void }) => (
  <div role="group" aria-label="Waiting period" className="flex flex-wrap gap-2">{DELAYS.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={`min-h-11 rounded-full px-4 text-sm font-semibold ${v === value ? "bg-bone text-ink" : "bg-panel text-silver"}`}>{text}</button>)}</div>
);
const Heading = ({ children }: { children: React.ReactNode }) => <h2 className="text-balance font-display text-3xl font-semibold leading-tight">{children}</h2>;
const Rows = ({ rows }: { rows: [string, React.ReactNode][] }) => <dl className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-4"><dt className="text-mute">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>;

export default function Page() { return <Gate>{(wallet) => <Vaults key={wallet.address} wallet={wallet} />}</Gate>; }
type Step = "home" | "limit" | "file" | "open" | "deposit" | "spend" | "rules" | "recover";
type Steps = ReturnType<typeof useSteps<Step>>;
function Vaults({ wallet }: { wallet: Stored }) {
  const steps = useSteps<Step>("home"), { step, go, home } = steps;
  const { value, error, refresh } = useVaults(wallet.address); const [pick, setPick] = useState(0); const [note, setNote] = useState("");
  const vault = value?.[pick] ?? value?.[0];
  const done = async (text: string) => { setNote(text); if (step !== "home") home(); await pause(1500); await refresh(); };
  if (step === "recover") return <Recover wallet={wallet} leave={() => { home(); void refresh(); }} />;
  if (value && !vault) return <SetUp wallet={wallet} steps={steps} done={async () => { await refresh(); home(); }} />;
  const part = vault && { wallet, vault, home, done };
  if (part && step === "deposit") return <Deposit {...part} />;
  if (part && step === "spend") return <Spend {...part} />;
  if (part && step === "rules") return <Rules {...part} />;
  return (
    <Screen title="Vault" back="/">
      {(value?.length ?? 0) > 1 && <div className="mb-3 flex gap-2">{value!.map((v, i) => <button key={v.address} type="button" aria-pressed={v === vault} onClick={() => setPick(i)} className={`min-h-9 rounded-full px-4 font-mono text-sm ${v === vault ? "bg-bone text-ink" : "bg-panel"}`}>{short(v.address)}</button>)}</div>}
      {vault ? <Manage wallet={wallet} vault={vault} note={note} go={(to) => { setNote(""); go(to); }} done={done} /> : error ? <p className="text-mute">{error}</p> : <Loading rows={2} label="Looking for your vault" />}
      <Lost onClick={() => go("recover")} />
    </Screen>
  );
}
const Lost = ({ onClick }: { onClick: () => void }) => <button type="button" onClick={onClick} className="mt-4 min-h-11 w-full text-sm text-silver">Phone lost or stolen? Use a recovery file</button>;

function SetUp({ wallet, steps: { step, go, back }, done }: { wallet: Stored; steps: Steps; done: () => Promise<void> }) {
  const [limit, setLimit] = useState(""); const [delay, setDelay] = useState(86400);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [recovery, setRecovery] = useState<Recovery | null>(null); const [file, setFile] = useState({ text: "", name: "" }); const [again, setAgain] = useState(""); const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [cost, setCost] = useState(0); const state = useWalletState(wallet.address);
  useEffect(() => { vaultCost().then((c) => setCost(c.total), () => {}); }, []);
  const amount = parseUnits(limit, 9);
  const run = async (work: () => Promise<void>) => { setBusy(true); setFail(""); await pause(60); try { await work(); } catch (e) { setFail(message(e)); } setBusy(false); };
  const name = recovery && `talon-recovery-${recovery.vault.slice(0, 6)}.json`;
  if (step === "limit") return (
    <Screen title="Set up a vault" back={back} foot={<Btn disabled={!amount} onClick={() => go("file")}>Continue</Btn>}>
      <Heading>Choose your rules</Heading>
      <div className="mt-6 space-y-6"><Field label="Daily limit in SOL" inputMode="decimal" placeholder="0.5" autoComplete="off" value={limit} onChange={(e) => setLimit(e.target.value)} />
        <div><p className="mb-2 text-sm text-mute">Anything bigger waits</p><Waits value={delay} onChange={setDelay} /></div></div>
      <Fault>{limit && amount === null && "Enter an amount in SOL."}</Fault>
      <p className="mt-5 text-sm text-mute">Pick a wait long enough for you to notice a theft. You can change both later.</p>
    </Screen>
  );
  if (step === "file" && amount) return (
    <Screen title="Set up a vault" back={busy ? () => {} : back} foot={!recovery
      ? <Btn disabled={busy || !pw || !!weakness(pw) || pw !== pw2} onClick={() => run(async () => { const made = await createRecovery(wallet, pw); saveFile(recoveryText(made), `talon-recovery-${made.vault.slice(0, 6)}.json`); setRecovery(made); setPw(""); setPw2(""); })}>{busy ? "Making your key…" : "Make and save recovery file"}</Btn>
      : <><Btn disabled={busy || !file.name || !again} onClick={() => run(async () => { const opened = await openRecovery(file.text, again); if (opened.key.address !== recovery.key.address) throw new Error("That's a different recovery file. Choose the one you just saved."); setAgain(""); setTested(true); go("open"); })}>{busy ? "Opening…" : "Test recovery file"}</Btn><Btn kind="ghost" disabled={busy} onClick={() => saveFile(recoveryText(recovery), name!)}>Save the file again</Btn></>}>
      <Heading>{recovery ? "Test your recovery file" : "Make your recovery file"}</Heading>
      <p className="mb-6 mt-3 text-silver">{recovery ? "Choose the file you just saved and enter its password. Then keep it somewhere away from this phone." : "It's a second key for emergencies. Use a different password from your wallet's, and never keep the file on this phone."}</p>
      {!recovery ? <div className="space-y-5"><Field label="Recovery password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /><Field label="Confirm recovery password" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
        : <div className="space-y-5"><FilePick label="Recovery file" name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Recovery password" type="password" autoComplete="off" value={again} onChange={(e) => setAgain(e.target.value)} /></div>}
      <Fault>{fail || (pw && weakness(pw)) || (pw2 && pw !== pw2 && "Passwords don't match.")}</Fault>
    </Screen>
  );
  if (step === "open" && amount && recovery && tested) return (
    <Screen title="Set up a vault" back={back}>
      <Heading>Open your vault</Heading>
      <div className="my-6"><Rows rows={[["Daily limit", `${formatUnits(amount, 9)} SOL`], ["Anything bigger waits", span(delay)], ["Solana keeps as deposit", `${sol(cost)} SOL`]]} /></div>
      <Sign wallet={wallet} label="Open vault" act={async (open) => { await openVault(wallet, recovery, amount, delay, open); await done(); }} />
    </Screen>
  );
  const on = !!state.value?.active;
  return (
    <Screen title="Vault" back="/" foot={<Btn disabled={!on} onClick={() => go("limit")}>Set up a vault</Btn>}>
      <Heading>Savings a thief can&apos;t empty</Heading>
      <p className="mb-6 mt-3 text-silver">Keep spending money in your wallet and the rest here. Solana enforces these rules, even against someone who has your key.</p>
      <ul className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">{[["send", "A daily limit", "Small amounts go out at once."], ["clock", "A waiting period", "Anything bigger waits, and you can cancel it."], ["key", "A recovery file", "Freezes the vault and moves it to a new wallet."]].map(([icon, title, text]) => <li key={title} className="flex items-center gap-4 py-4"><Icon n={icon} s={22} /><span><span className="block font-medium">{title}</span><span className="block text-sm text-mute">{text}</span></span></li>)}</ul>
      {state.value && !on && <div className="mt-3"><Notice quiet>Add SOL to turn your wallet on first.</Notice></div>}
      <Lost onClick={() => go("recover")} />
    </Screen>
  );
}

type Part = { wallet: Stored; vault: FoundVault; home: () => void; done: (note: string) => Promise<void> };
function Manage({ wallet, vault, note, go, done }: Omit<Part, "home"> & { note: string; go: (to: "deposit" | "spend" | "rules") => void }) {
  const now = useNow(), left = leftToday(vault, now), lit = vault.limit ? Math.ceil(Number((left * 20n) / vault.limit)) : 0;
  return (<>
    <section className="card rounded-[28px] p-5">
      <p className="mb-2 text-sm text-silver">In your vault</p><Big units={BigInt(vault.balance)} />
      {/* What is left of today's limit, as twenty dots. */}
      <div aria-hidden className="mt-6 flex justify-between">{Array.from({ length: 20 }, (_, i) => <span key={i} className={`h-2 w-2 rounded-full ${i < lit ? "bg-bone" : "bg-bone/15"}`} />)}</div>
      <p className="mt-3 flex justify-between text-sm"><span className="text-silver">Left to spend today</span><span>{formatUnits(left, 9)} of {formatUnits(vault.limit, 9)} SOL</span></p>
    </section>
    {vault.frozen && <div className="mt-3"><Notice>This vault is frozen. Only its recovery file can unfreeze it.</Notice></div>}
    {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}
    {vault.waiting && <WaitingCard wallet={wallet} vault={vault} now={now} done={done} />}
    <nav aria-label="Vault actions" className="my-3 grid grid-cols-3 gap-2">{([["deposit", "receive", "Deposit"], ["spend", "send", "Send out"], ["rules", "clock", "Rules"]] as const).map(([to, icon, text]) => <button key={to} type="button" onClick={() => go(to)} disabled={vault.frozen && to !== "deposit"} className="flex flex-col items-center gap-2 rounded-[22px] bg-panel pb-3 pt-4 text-sm font-medium active:bg-raised disabled:opacity-35"><Icon n={icon} s={22} />{text}</button>)}</nav>
    <Rows rows={[["Anything bigger waits", span(vault.delay)], ["Recovery key", <span key="r" className="font-mono text-sm">{short(vault.recovery)}</span>]]} />
  </>);
}

function Deposit({ wallet, vault, home, done }: Part) {
  const [text, setText] = useState(""); const amount = parseUnits(text, 9), state = useWalletState(wallet.address), have = state.value && BigInt(state.value.sendable);
  const over = !!amount && have !== undefined && amount > have;
  return (
    <Screen title="Deposit" back={home}>
      <Field label={`Amount in SOL${have === undefined ? "" : ` (you have ${formatUnits(have, 9)})`}`} inputMode="decimal" placeholder="0" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} side={have ? <button type="button" onClick={() => setText(plainUnits(have, 9))} className="min-h-11 px-3 text-sm font-semibold text-silver">Max</button> : undefined} />
      <Fault>{text && amount === null ? "Enter an amount in SOL." : over && "That's more than your balance."}</Fault>
      <p className="mb-6 mt-4 text-sm text-mute">Goes from your wallet to your vault at once. Taking it out again follows the vault&apos;s rules.</p>
      <Sign wallet={wallet} label="Deposit" disabled={!amount || over} act={async (open) => { await signAndSend(wallet, await quote(wallet, vault.address, amount!), open); await done(`${formatUnits(amount!, 9)} SOL is on its way to your vault.`); }} />
    </Screen>
  );
}

function Spend({ wallet, vault, home, done }: Part) {
  const [text, setText] = useState(""); const [to, setTo] = useState(""); const contacts = useContacts(), left = leftToday(vault, useNow()); const amount = parseUnits(text, 9), later = !!amount && amount > left;
  const err = text && amount === null ? "Enter an amount in SOL." : amount && amount > BigInt(vault.balance) ? "That's more than the vault holds." : to && !isAddress(to) ? "Enter a valid Solana address." : to === vault.address ? "That's the vault itself." : later && vault.waiting ? "That's over today's limit, and something is waiting already." : "";
  return (
    <Screen title="Send out" back={home}>
      <div className="space-y-5">
        <Field label="Amount in SOL" inputMode="decimal" placeholder="0" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        <div><Field label="Recipient" value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Paste a Solana address" spellCheck={false} autoCapitalize="none" autoComplete="off" />
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5">{[{ name: "My wallet", address: wallet.address }, ...contacts].map((c) => <button key={c.address} type="button" aria-pressed={to === c.address} onClick={() => setTo(c.address)} className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-sm font-medium ${to === c.address ? "bg-bone text-ink" : "bg-panel"}`}><Avatar address={c.address} size={30} />{c.name}</button>)}</div></div>
      </div>
      <Fault>{err}</Fault>
      {!err && amount && isAddress(to) ? <><div className="mt-5 rounded-2xl bg-panel p-4"><AddressBlock address={to} /></div><p className="mt-3 text-sm text-silver">{later ? `This is over today's limit, so it waits ${span(vault.delay)}. You can cancel it until then.` : "Within today's limit, so it goes out now."}</p></> : null}
      <div className="mt-6"><Sign wallet={wallet} label={later ? "Ask to send" : "Send now"} disabled={!amount || !isAddress(to) || !!err} act={async (open) => {
        const least = await minimumTo(to); if (amount! < BigInt(least)) throw new Error(`That address is new, so it needs at least ${sol(least)} SOL.`);
        await actOnVault({ type: later ? "requestTransfer" : "spend", vault: vault.address, to, amount: amount!.toString() }, [{ vault: wallet, open }]);
        await done(later ? "Asked. It can go out once the wait is over." : `${formatUnits(amount!, 9)} SOL sent from your vault.`);
      }} /></div>
    </Screen>
  );
}

function Rules({ wallet, vault, home, done }: Part) {
  const [text, setText] = useState(plainUnits(vault.limit, 9)); const [delay, setDelay] = useState(vault.delay); const limit = parseUnits(text, 9);
  const same = limit === vault.limit && delay === vault.delay, now = limit !== null && limit < vault.limit && delay === vault.delay;
  return (
    <Screen title="Change the rules" back={home}>
      <div className="space-y-6"><Field label="Daily limit in SOL" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        <div><p className="mb-2 text-sm text-mute">Anything bigger waits</p><Waits value={delay} onChange={setDelay} /></div></div>
      <p className="mb-6 mt-5 text-sm text-silver">{same ? "Lowering the limit is immediate. Anything else waits, so a thief can't loosen your rules." : now ? "Lower limit: this takes effect now." : vault.waiting ? "Something is waiting already. Finish or cancel it first." : `This waits ${span(vault.delay)} before it takes effect.`}</p>
      <Sign wallet={wallet} label="Change rules" disabled={limit === null || same || (!now && !!vault.waiting)} act={async (open) => { await actOnVault({ type: "requestSettings", vault: vault.address, limit: limit!.toString(), delay, recovery: vault.recovery }, [{ vault: wallet, open }]); await done(now ? "Your new limit is on." : "Asked. The new rules start once the wait is over."); }} />
    </Screen>
  );
}

const describe = (vault: FoundVault) => { const w = vault.waiting!; return w.kind === "transfer" ? `${formatUnits(w.amount, 9)} SOL to ${short(w.to)}` : `New rules: ${formatUnits(w.limit, 9)} SOL a day, ${span(w.delay)} wait${w.recovery !== vault.recovery ? ", and a different recovery key" : ""}`; };
function WaitingCard({ wallet, vault, now, done }: { wallet: Stored; vault: FoundVault; now: number; done: Part["done"] }) {
  const waiting = vault.waiting!; const [cancel, setCancel] = useState(false); const [busy, setBusy] = useState(false); const [fail, setFail] = useState("");
  // Solana's clock can run a little behind this phone's.
  const wait = waiting.ready + 5 - now, left = waiting.kind === "transfer" && waiting.amount > BigInt(vault.balance);
  const finish = async () => { setBusy(true); setFail(""); try { await finishWaiting(vault.address, waiting.kind === "transfer" ? waiting.to : vault.address, waiting.id); await done("Done."); } catch (e) { setFail(message(e)); } setBusy(false); };
  return (
    <section aria-label="Waiting" className="mt-3 rounded-[24px] border border-raised p-5">
      <p className="flex justify-between text-sm text-mute"><span>Waiting</span><span role="timer">{wait > 0 ? `${span(wait)} left` : "Ready"}</span></p>
      <p className="mt-1 text-lg font-medium">{describe(vault)}</p>
      <p className="mt-2 text-sm text-warn">Didn&apos;t ask for this? Cancel it, then use your recovery file.</p>
      {left && <p className="mt-2 text-sm text-warn">The vault holds less than this now.</p>}
      <Fault>{fail}</Fault>
      <div className="mt-4">{cancel ? <Sign wallet={wallet} label="Cancel this request" back={() => setCancel(false)} act={async (open) => { await actOnVault({ type: "cancel", vault: vault.address, id: waiting.id.toString() }, [{ vault: wallet, open }]); await done("Cancelled."); }} />
        : <div className="grid grid-cols-2 gap-2"><Btn kind="ghost" disabled={busy} onClick={() => setCancel(true)}>Cancel</Btn><Btn disabled={busy || wait > 0 || vault.frozen || left} onClick={finish}>{busy ? "Working…" : "Finish"}</Btn></div>}</div>
    </section>
  );
}

function Recover({ wallet, leave }: { wallet: Stored; leave: () => void }) {
  const [file, setFile] = useState({ text: "", name: "" }); const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [note, setNote] = useState("");
  const [recovery, setRecovery] = useState<Recovery | null>(null); const [vault, setVault] = useState<FoundVault | null>(null); const [move, setMove] = useState(false); const mine = useWalletState(wallet.address);
  const run = async (work: () => Promise<void>) => { setBusy(true); setFail(""); setNote(""); await pause(60); try { await work(); } catch (e) { setFail(message(e)); } setBusy(false); };
  const load = async (r: Recovery) => { const v = await vaultAt(r.vault); if (!v) throw new Error("There's no vault at the address in this file."); if (v.recovery !== r.key.address) throw new Error("This file is no longer the vault's recovery key."); setVault(v); };
  const holder = () => ({ vault: recovery!.key, open: () => unlock(recovery!.key, pw) });
  const act = (op: Parameters<typeof actOnVault>[0], text: string) => run(async () => { await actOnVault(op, [holder()]); await pause(1500); await load(recovery!); setNote(text); });
  if (!recovery || !vault) return (
    <Screen title="Recover a vault" back={leave} foot={<Btn disabled={busy || !file.name || !pw} onClick={() => run(async () => { const r = await openRecovery(file.text, pw); await load(r); await activateRecovery(r.key); setRecovery(r); })}>{busy ? "Opening…" : "Open recovery file"}</Btn>}>
      <Heading>Use your recovery file</Heading><p className="mb-6 mt-3 text-silver">It can freeze the vault, cancel what&apos;s waiting, and move the vault to this wallet.</p>
      <div className="space-y-5"><FilePick label="Recovery file" name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Recovery password" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <Fault>{fail}</Fault>
    </Screen>
  );
  const ours = vault.owner === wallet.address;
  return (
    <Screen title="Recover a vault" back={leave} foot={<Btn kind="ghost" disabled={busy} onClick={leave}>Done</Btn>}>
      <section className="card rounded-[28px] p-5"><p className="mb-2 text-sm text-silver">Vault <span className="font-mono">{short(vault.address)}</span></p><Big units={BigInt(vault.balance)} /><p className="mt-4 text-sm text-silver">{vault.frozen ? "Frozen. Nothing can leave it." : "Not frozen."} {ours ? "It belongs to this wallet." : `It belongs to ${short(vault.owner)}.`}</p></section>
      {vault.waiting && <div className="mt-3"><Notice>Waiting: {describe(vault)}</Notice></div>}
      {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}<Fault>{fail}</Fault>
      <div className="mt-4 space-y-2">
        {!vault.frozen && <Btn disabled={busy} onClick={() => act({ type: "freeze", vault: vault.address, frozen: true }, "Frozen. Nothing can leave the vault.")}>{busy ? "Working…" : "Freeze the vault now"}</Btn>}
        {vault.frozen && ours && <Btn disabled={busy} onClick={() => act({ type: "freeze", vault: vault.address, frozen: false }, "Unfrozen.")}>{busy ? "Working…" : "Unfreeze"}</Btn>}
        {!vault.frozen && vault.waiting && <Btn kind="ghost" disabled={busy} onClick={() => act({ type: "cancel", vault: vault.address, id: vault.waiting!.id.toString() }, "Cancelled.")}>Cancel what&apos;s waiting</Btn>}
        {!ours && !move && <Btn kind={vault.frozen ? "primary" : "ghost"} disabled={busy || !mine.value?.active} onClick={() => setMove(true)}>Move it to this wallet</Btn>}
        {!ours && mine.value && !mine.value.active && <Notice quiet>Add SOL to turn this wallet on first.</Notice>}
        {!ours && move && <section className="rounded-[24px] bg-panel p-5"><p className="mb-4 text-sm text-silver">The old wallet loses the vault at once. Only do this from a wallet the thief doesn&apos;t have.</p><Sign wallet={wallet} label="Move the vault here" back={() => setMove(false)} act={async (open) => { await actOnVault({ type: "recover", vault: vault.address }, [holder(), { vault: wallet, open }]); setMove(false); await pause(1500); await load(recovery); setNote("The vault is yours in this wallet. Make sure this wallet is backed up."); }} /></section>}
      </div>
    </Screen>
  );
}
