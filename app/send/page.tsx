"use client";
import { Link } from "@/components/link";
import { useCallback, useEffect, useState } from "react";
import { Activate, Gate } from "@/components/gate";
import { HealthNotice } from "@/components/health";
import { DotMark } from "@/components/mark";
import { Scanner, type Scanned } from "@/components/scanner";
import { TokenPicker } from "@/components/token-picker";
import { Sign } from "@/components/sign";
import { AddressBlock, Avatar, Btn, Chip, Coin, Fault, Field, Icon, Notice, Screen } from "@/components/ui";
import { NETWORK_FEE, isAddress } from "@/lib/account";
import { useSteps } from "@/lib/back";
import { lookalike, saveContact, useContacts } from "@/lib/contacts";
import { useHidden } from "@/lib/hidden";
import { isSolName, resolveName } from "@/lib/names";
import { formatUnits, parseUnits, plainUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { checkTransfer, deliver, explorer, matches, outcome, quote, short, signTransfer, sol, useTokens, useWalletState, type Change, type Quote, type Signed } from "@/lib/wallet";

export default function Page() { return <Gate>{(wallet) => <Send wallet={wallet} />}</Gate>; }

function Send({ wallet }: { wallet: Stored }) {
  const { step, go, back, home } = useSteps<"form" | "scan" | "token" | "review" | "sent">("form");
  const state = useWalletState(wallet.address), held = useTokens(wallet.address), contacts = useContacts(), hidden = useHidden();
  const [asset, setAsset] = useState(""); const [typed, setTo] = useState(""); const [amt, setAmt] = useState("");
  const [q, setQ] = useState<Quote | null>(null); const [busy, setBusy] = useState(""); const [fail, setFail] = useState(""); const [sent, setSent] = useState<Sending | null>(null);
  useEffect(() => {
    // Only what the address gives: someone quick may have typed the rest already.
    const query = new URLSearchParams(location.search), given = (name: string, set: (value: string) => void) => { const value = query.get(name); if (value) set(value); };
    given("asset", setAsset); given("to", setTo); given("amount", setAmt);
    if (query.has("scan")) go("scan", true);
  }, [go]);
  // Back at the form: what was reviewed no longer counts.
  useEffect(() => { if (step === "form") { setQ(null); setFail(""); } }, [step]);

  const token = held.value?.find((t) => t.mint === asset), symbol = token?.symbol ?? "SOL", decimals = token?.decimals ?? 9;
  const balance = asset ? token?.amount : state.value && BigInt(state.value.sendable);
  // A .sol name is looked up as it is typed, and only its owner is ever sent to.
  const named = isSolName(typed), solName = typed.trim().toLowerCase();
  const [lookup, setLookup] = useState<{ name: string; address?: string; error?: string } | null>(null);
  useEffect(() => {
    setLookup(null);
    if (!named) return;
    const t = setTimeout(() => resolveName(solName).then((address) => setLookup({ name: solName, address }), (e) => setLookup({ name: solName, error: (e as Error).message })), 350);
    return () => clearTimeout(t);
  }, [named, solName]);
  const to = named ? (lookup?.name === solName && lookup.address) || "" : typed;
  const units = parseUnits(amt, decimals), twin = isAddress(to) ? lookalike(to, contacts) : undefined;
  const err = to && !isAddress(to) ? "Enter a valid Solana address." : to === wallet.address ? "That's your own address." : amt && units === null ? `Enter an amount in ${symbol}.` : balance !== undefined && units && units > balance ? "That's more than your balance." : "";
  const ready = !!to && !!units && !err && !!state.value?.active && balance !== undefined && !busy;

  const scanned = (s: Scanned) => { setTo(s.address); if (s.amount) setAmt(s.amount); setAsset(s.mint ?? ""); home(); };
  const paste = async () => { try { setTo((await navigator.clipboard.readText()).trim()); } catch { setFail("This browser didn't let Talon paste. Press and hold the field instead."); } };
  const review = async () => { setBusy("Checking…"); setFail(""); try { setQ(await quote(wallet, to, units!, token)); go("review"); } catch (e) { setFail((e as Error).message); } setBusy(""); };
  // Reading takes a while, and a signature only lasts two minutes. So what it is signed with is asked for again, and only what was read is sent.
  const send = async (open: () => Promise<Uint8Array>) => {
    const now = await quote(wallet, q!.to, q!.lamports, token);
    if (now.token?.rent !== q!.token?.rent || now.token?.decimals !== q!.token?.decimals) { setQ(now); throw new Error("It has changed meanwhile. This is what it does now."); }
    const signed = await signTransfer(wallet, now, open), id = await deliver(signed, wallet.address);
    setSent({ q: now, signed, id }); setAmt(""); setTo(""); go("sent", true);
  };

  if (step === "scan") return <Scanner onClose={back} onType={home} onScan={scanned} />;
  if (step === "sent" && sent) return <Sent wallet={wallet} {...sent} />;
  if (step === "review" && q) return <Review wallet={wallet} q={q} name={contacts.find((c) => c.address === q.to)?.name ?? (named ? solName : undefined)} twin={twin?.name} send={send} back={back} />;
  return (
    <Screen title="Send" back="/" foot={<Btn disabled={!ready} onClick={review}>{busy || "Review"}</Btn>}>
      <HealthNotice address={wallet.address} />
      {state.value && !state.value.active && <div className="mb-4"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
      <div className="card rounded-[28px] p-5">
        <div className="flex items-center gap-3">
          <input value={amt} onChange={(e) => setAmt(e.target.value)} aria-label={`Amount in ${symbol}`} inputMode="decimal" placeholder="0" autoComplete="off" className={`min-w-0 flex-1 bg-transparent font-display font-semibold tracking-tight text-bone outline-none placeholder:text-bone/30 ${amt.length > 8 ? "text-3xl" : "text-5xl"}`} />
          <button onClick={() => go("token")} aria-label={`Sending ${symbol}. Change`} className="flex shrink-0 items-center gap-2 rounded-full bg-bone/10 py-1.5 pl-1.5 pr-3 font-semibold"><Coin mint={asset || "SOL"} size={32} />{asset && !token?.known ? "" : symbol}<Icon n="down" s={16} /></button>
        </div>
        <div className="mt-4 flex min-h-9 items-center justify-between gap-3 text-sm text-silver"><span className="min-w-0 truncate">{balance !== undefined ? `Available ${formatUnits(balance, decimals)} ${symbol}` : asset && held.value ? "You don't hold this token" : state.error || held.error || "Loading balance…"}</span>{!!balance && <button onClick={() => setAmt(plainUnits(balance, decimals))} className="min-h-9 shrink-0 rounded-full bg-bone/10 px-4 font-semibold text-bone">Max</button>}</div>
      </div>
      {token && !token.known && <div className="mt-3"><Notice>This token is unverified. Anyone can make one and call it anything.</Notice></div>}
      <div className="mt-6"><Field label="Recipient" value={typed} onChange={(e) => { setTo(e.target.value.trim()); setFail(""); }} placeholder="Address or name.sol" spellCheck={false} autoCapitalize="none" autoCorrect="off" autoComplete="off"
        side={<>{!typed && <button type="button" onClick={paste} className="min-h-11 rounded-full px-3 text-sm font-semibold text-silver">Paste</button>}<button type="button" onClick={() => go("scan")} aria-label="Scan a QR code" className="grid h-11 w-11 shrink-0 place-items-center"><Icon n="scan" /></button></>} /></div>
      {named && <p role="status" className="mt-3 flex items-center gap-2.5 px-1 text-sm">{lookup?.address ? <><Avatar address={lookup.address} size={28} /><span className="text-silver">{lookup.name} is <span className="font-mono">{short(lookup.address)}</span></span></> : <span className={lookup?.error ? "text-warn" : "text-mute"}>{lookup?.error ?? "Looking up the name…"}</span>}</p>}
      {contacts.length > 0 ? <div aria-label="Contacts" role="group" className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1">{contacts.map((c) => <button key={c.address} aria-pressed={c.address === to} onClick={() => setTo(c.address)} className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-sm font-medium ${c.address === to ? "bg-bone text-ink" : "bg-panel"}`}><Avatar address={c.address} size={30} />{c.name}</button>)}</div> : <p className="mt-4 px-1 text-sm text-mute"><Link href="/contacts" className="text-silver">Add contacts</Link> to send without pasting.</p>}
      {twin && <div className="mt-4"><Notice>This looks like {twin.name}&apos;s address, but it&apos;s a different one. Check every character.</Notice></div>}
      <Fault>{err || fail}</Fault>
      {step === "token" && <TokenPicker tokens={(held.value ?? []).filter((t) => !hidden.includes(t.mint) || t.mint === asset)} sol={state.value && BigInt(state.value.sendable)} asset={asset} pick={(mint) => { if (mint !== asset) { setAsset(mint); setAmt(""); } back(); }} close={back} />}
    </Screen>
  );
}

/** What Solana says it will do, before anything is signed, and the password or fingerprint that sends exactly that. */
function Review({ wallet, q, name, twin, send, back }: { wallet: Stored; q: Quote; name?: string; twin?: string; send: (open: () => Promise<Uint8Array>) => Promise<void>; back: () => void }) {
  const [answer, setAnswer] = useState<{ q: Quote; changes?: Change[]; fail?: string } | null>(null);
  const ask = useCallback(() => { setAnswer(null); checkTransfer(wallet, q).then((changes) => setAnswer({ q, changes }), (e) => setAnswer({ q, fail: (e as Error).message })); }, [wallet, q]);
  useEffect(ask, [ask]);
  // Solana's answer counts only for what is on screen.
  const { changes, fail } = answer?.q === q ? answer : {}, ok = !!changes && matches(q, changes);
  const delta = (text: string | undefined, decimals: number, symbol: string) => { const v = BigInt(text ?? "0"); return v === 0n ? null : `${v > 0n ? "+" : "−"}${formatUnits(v < 0n ? -v : v, decimals)} ${symbol}`; };
  const foot = fail ? <><Btn onClick={ask}>Check again</Btn><Btn kind="ghost" onClick={back}>Cancel</Btn></> : <Sign wallet={wallet} label="Send now" disabled={!ok} act={send} back={back} />;
  return (
    <Screen title="Review" back={back} foot={foot}>
      <div className="card rounded-[28px] p-5"><p className="text-sm text-silver">You send</p>
        <p className="mt-1 break-all font-display text-[42px] font-semibold leading-tight tracking-tight">{formatUnits(q.lamports, q.decimals)}<span className="ml-2 text-xl text-silver">{q.symbol}</span></p></div>
      <div className="mt-3 rounded-[24px] bg-panel p-5"><div className="flex items-center gap-3"><Avatar address={q.to} size={40} /><p className="min-w-0 truncate font-medium">{name ? `To ${name}` : "To this address"}</p></div><div className="mt-3"><AddressBlock address={q.to} /></div></div>
      {twin && <div className="mt-3"><Notice>This looks like {twin}&apos;s address, but it&apos;s a different one.</Notice></div>}
      <section aria-label="What Solana says will happen" aria-busy={!answer} className="mt-3 rounded-[24px] border border-raised p-5">
        {ok ? <p className="flex items-center gap-2 font-medium"><Icon n="check" s={18} />Solana checked it. Nothing has moved yet.</p> : <p className="text-mute">{changes || fail ? "Nothing was sent." : "Asking Solana what this does…"}</p>}
        {changes && <dl className="mt-3 space-y-2">{changes.map((c) => { const rows = [delta(c.units, q.decimals, q.symbol), delta(c.lamports, 9, "SOL")].filter(Boolean); return rows.length ? <div key={c.who} className="flex justify-between gap-4"><dt className="text-mute">{c.who === "you" ? "Your wallet" : name ? `${name}'s wallet` : "Their wallet"}</dt><dd className="text-right">{rows.map((r) => <span key={r} className="block">{r}</span>)}</dd></div> : null; })}</dl>}
        {ok && <p className="mt-3 text-sm text-mute">Includes the {sol(Number(NETWORK_FEE))} SOL network fee{q.token?.rent ? `, and ${sol(Number(q.token.rent))} SOL to open their account for this token` : ""}. Once sent, it can&apos;t be undone.</p>}
      </section>
      {changes && !ok && <div className="mt-3"><Notice>Solana&apos;s answer doesn&apos;t match what you asked for, so Talon won&apos;t send it.</Notice></div>}
      <Fault>{fail}</Fault>
    </Screen>
  );
}

/** What was sent. No `id` if it arrived and its receipt got lost. */
type Sending = { q: Quote; signed: Signed; id: string | null };
function Sent({ wallet, q, signed, id }: Sending & { wallet: Stored }) {
  const [result, setResult] = useState<"pending" | "confirmed" | "failed" | "unknown">(id ? "pending" : "confirmed");
  const [name, setName] = useState(""); const [fail, setFail] = useState(""); const contact = useContacts().find((c) => c.address === q.to); const [known] = useState(!!contact);
  useEffect(() => { void outcome(id, signed, wallet.address).then(setResult); }, [id, signed, wallet.address]);
  const what = `${formatUnits(q.lamports, q.decimals)} ${q.symbol}`;
  return (
    <Screen title={result === "confirmed" ? "Sent" : result === "failed" ? "Not sent" : "Sending"} back="/" foot={<Btn href="/" replace>Done</Btn>}>
      <div className="flex flex-col items-center pt-6 text-center">
        <div className="grid h-28 place-items-center">{result === "confirmed" || result === "failed" ? <span className={`grid h-20 w-20 place-items-center rounded-full text-ink ${result === "failed" ? "bg-warn" : "bg-bone"}`}><Icon n={result === "failed" ? "close" : "check"} s={34} /></span> : <DotMark size={112} blinks={result === "pending"} />}</div>
        <p role="status" className="mt-6 break-all font-display text-3xl font-semibold">{result === "confirmed" ? `${what} sent` : result === "failed" ? "This transfer failed" : `${what} on its way`}</p>
        <p className="mt-2 text-mute">{result === "failed" ? "Nothing left your wallet." : result === "unknown" ? "Solana is slow to confirm. Check Activity before you send again." : `To ${contact?.name ?? short(q.to)}`}</p>
        <a href={id ? explorer("tx", id) : explorer("address", wallet.address)} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-2 py-2 text-sm text-silver">See it on Solana Explorer<Icon n="out" s={15} /></a>
      </div>
      {result === "confirmed" && !contact && <form className="mt-8 rounded-[24px] border border-raised p-5" onSubmit={(e) => { e.preventDefault(); try { saveContact(name, q.to); } catch (x) { setFail((x as Error).message); } }}>
        <Field label="Save them as a contact" placeholder="Name" maxLength={30} autoComplete="off" value={name} onChange={(e) => { setName(e.target.value); setFail(""); }} side={<Chip onClick={() => { try { saveContact(name, q.to); } catch (x) { setFail((x as Error).message); } }}>Save contact</Chip>} /><Fault>{fail}</Fault></form>}
      {result === "confirmed" && contact && !known && <p role="status" className="mt-6 text-center text-sm text-silver">Saved as {contact.name}.</p>}
    </Screen>
  );
}
