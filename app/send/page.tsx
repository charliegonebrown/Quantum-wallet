"use client";
import { Link } from "@/components/link";
import { useEffect, useRef, useState } from "react";
import { Activate, Gate } from "@/components/gate";
import { HealthNotice } from "@/components/health";
import { DotMark } from "@/components/mark";
import { Scanner, type Scanned } from "@/components/scanner";
import { TokenPicker } from "@/components/token-picker";
import { AddressBlock, Avatar, Btn, Chip, Coin, Fault, Field, Icon, Notice, Screen } from "@/components/ui";
import { NETWORK_FEE, isAddress } from "@/lib/account";
import { useSteps } from "@/lib/back";
import { waitFor } from "@/lib/chain";
import { lookalike, saveContact, useContacts } from "@/lib/contacts";
import { biometric } from "@/lib/device";
import { useHidden } from "@/lib/hidden";
import { isSolName, resolveName } from "@/lib/names";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { formatUnits, parseUnits, plainUnits } from "@/lib/units";
import { unlock, type Stored } from "@/lib/vault";
import { checkTransfer, explorer, matches, quote, sendSigned, short, signTransfer, sol, useTokens, useWalletState, type Change, type Quote, type Signed } from "@/lib/wallet";

const TTL = 110; // A little less than the 300 slots the signature allows.
export default function Page() { return <Gate>{(wallet) => <Send wallet={wallet} />}</Gate>; }

function Send({ wallet }: { wallet: Stored }) {
  const { step, go, back, home } = useSteps<"form" | "scan" | "token" | "review" | "sent">("form");
  const state = useWalletState(wallet.address), held = useTokens(wallet.address), contacts = useContacts(), hidden = useHidden();
  const [asset, setAsset] = useState(""); const [typed, setTo] = useState(""); const [amt, setAmt] = useState("");
  const [q, setQ] = useState<Quote | null>(null); const [answer, setAnswer] = useState<{ q: Quote; signed: Signed; changes: Change[]; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(""); const [fail, setFail] = useState(""); const [sent, setSent] = useState<{ q: Quote; id: string } | null>(null);
  // Solana's answer counts only for what is on screen: someone may have gone back and reviewed something else meanwhile.
  const checked = answer && answer.q === q ? answer : null;
  const signing = useRef(false);
  useEffect(() => {
    // Only what the address gives: someone quick may have typed the rest already.
    const query = new URLSearchParams(location.search), given = (name: string, set: (value: string) => void) => { const value = query.get(name); if (value) set(value); };
    given("asset", setAsset); given("to", setTo); given("amount", setAmt);
    if (query.has("scan")) go("scan", true);
  }, [go]);
  // Back at the form: what was reviewed or signed no longer counts.
  useEffect(() => { if (step === "form") { setQ(null); setAnswer(null); setFail(""); } }, [step]);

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
  // Sign, then ask Solana what it would do, then send only if that is what was reviewed.
  const sign = async (open: () => Promise<Uint8Array>) => {
    if (signing.current || !q) return; signing.current = true; setBusy("Signing…"); setFail(""); await new Promise((r) => setTimeout(r, 60));
    try { const signed = await signTransfer(wallet, q, open); setBusy("Checking with Solana…"); const changes = await checkTransfer(signed); setAnswer({ q, signed, changes, ok: matches(q, changes) }); scrollTo(0, 0); } catch (e) { setFail((e as Error).message); }
    setBusy(""); signing.current = false;
  };
  const send = async () => {
    if (signing.current || !checked?.ok) return; signing.current = true; setBusy("Sending…"); setFail("");
    try { const id = await sendSigned(wallet, checked.signed); setSent({ q: checked.q, id: id ?? "" }); setAmt(""); setTo(""); go("sent", true); } catch (e) { setFail((e as Error).message); }
    setBusy(""); signing.current = false;
  };

  if (step === "scan") return <Scanner onClose={back} onType={home} onScan={scanned} />;
  if (step === "sent" && sent) return <Sent wallet={wallet} {...sent} />;
  if (step === "review" && q) return <Review wallet={wallet} q={q} name={contacts.find((c) => c.address === q.to)?.name ?? (named ? solName : undefined)} twin={twin?.name} checked={checked} busy={busy} fail={fail} clear={() => setFail("")} sign={sign} send={send} back={back} />;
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

type ReviewProps = { wallet: Stored; q: Quote; name?: string; twin?: string; checked: { changes: Change[]; ok: boolean } | null; busy: string; fail: string; clear: () => void; sign: (open: () => Promise<Uint8Array>) => Promise<void>; send: () => Promise<void>; back: () => void };
/** Everything the signature covers; then what Solana says it will do; then the button that sends it. */
function Review({ wallet, q, name, twin, checked, busy, fail, clear, sign, send, back }: ReviewProps) {
  const [left, setLeft] = useState(TTL); const [pw, setPw] = useState(""); const [finger, setFinger] = useState(() => hasPasskey(wallet.address));
  useEffect(() => {
    const end = Date.now() + TTL * 1000; setLeft(TTL);
    const i = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 500);
    return () => clearInterval(i);
  }, [q]);
  const over = left === 0, clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const delta = (text: string | undefined, decimals: number, symbol: string) => { const v = BigInt(text ?? "0"); return v === 0n ? null : `${v > 0n ? "+" : "−"}${formatUnits(v < 0n ? -v : v, decimals)} ${symbol}`; };
  const row = (k: string, v: React.ReactNode, warn?: boolean) => <div key={k} className="flex justify-between gap-6 py-3.5"><dt className="text-mute">{k}</dt><dd className={`whitespace-nowrap ${warn ? "text-warn" : ""}`}>{v}</dd></div>;
  const foot = checked ? (<><Btn disabled={!checked.ok || over || !!busy} onClick={send}>{busy || "Send now"}</Btn><Btn kind="ghost" disabled={!!busy} onClick={back}>Cancel</Btn></>)
    : finger ? (<><Btn disabled={over || !!busy} onClick={() => sign(() => openWithPasskey(wallet))}><Icon n="finger" />{busy || `Sign with ${biometric()}`}</Btn><Btn kind="ghost" disabled={!!busy} onClick={() => { setFinger(false); clear(); }}>Use password</Btn></>)
    : <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pw && !busy && !over) void sign(() => unlock(wallet, pw)); }}><Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); clear(); }} /><Btn disabled={over || !pw || !!busy} submit>{busy || "Sign and check"}</Btn></form>;
  return (
    <Screen title="Review" back={busy ? () => {} : back} foot={foot}>
      <div className="card rounded-[28px] p-5"><p className="text-sm text-silver">You send</p>
        <p className="mt-1 break-all font-display text-[42px] font-semibold leading-tight tracking-tight">{formatUnits(q.lamports, q.decimals)}<span className="ml-2 text-xl text-silver">{q.symbol}</span></p></div>
      <div className="mt-3 rounded-[24px] bg-panel p-5"><div className="flex items-center gap-3"><Avatar address={q.to} size={40} /><p className="min-w-0 truncate font-medium">{name ? `To ${name}` : "To this address"}</p></div><div className="mt-3"><AddressBlock address={q.to} /></div></div>
      {twin && <div className="mt-3"><Notice>This looks like {twin}&apos;s address, but it&apos;s a different one.</Notice></div>}
      {checked ? (
        <section aria-label="What Solana says will happen" className="mt-3 rounded-[24px] border border-raised p-5">
          <p className="flex items-center gap-2 font-medium"><Icon n="check" s={18} />Solana checked it. Nothing has moved yet.</p>
          <dl className="mt-3 space-y-2">{checked.changes.map((c) => { const rows = [delta(c.units, q.decimals, q.symbol), delta(c.lamports, 9, "SOL")].filter(Boolean); return rows.length ? <div key={c.who} className="flex justify-between gap-4"><dt className="text-mute">{c.who === "you" ? "Your wallet" : name ? `${name}'s wallet` : "Their wallet"}</dt><dd className="text-right">{rows.map((r) => <span key={r} className="block">{r}</span>)}</dd></div> : null; })}</dl>
        </section>
      ) : (
        <dl className="mt-3 divide-y divide-line/60 rounded-[24px] bg-panel px-5">
          {!!q.token?.rent && row("Opening their token account", `${sol(Number(q.token.rent))} SOL`)}
          {row("Network fee", `${sol(Number(NETWORK_FEE))} SOL`)}
          {row("Expires in", clock, over)}
        </dl>
      )}
      {checked && !checked.ok && <div className="mt-3"><Notice>Solana&apos;s answer doesn&apos;t match what you reviewed, so Talon won&apos;t send it. Nothing was sent.</Notice></div>}
      <p className="mt-4 px-1 text-sm text-mute">{over ? "This request expired. Go back and review it again." : checked ? "Once sent, it can't be undone." : "Check the address. After you sign, Solana shows what will change before anything moves."}</p>
      <Fault>{fail}</Fault>
    </Screen>
  );
}

function Sent({ wallet, q, id }: { wallet: Stored; q: Quote; id: string }) {
  const [result, setResult] = useState<"pending" | "confirmed" | "failed" | "unknown">(id ? "pending" : "confirmed");
  const [name, setName] = useState(""); const [fail, setFail] = useState(""); const contact = useContacts().find((c) => c.address === q.to); const [known] = useState(!!contact);
  useEffect(() => { if (id) waitFor(id).then(setResult, () => setResult("unknown")); }, [id]);
  const what = `${formatUnits(q.lamports, q.decimals)} ${q.symbol}`;
  return (
    <Screen title={result === "confirmed" ? "Sent" : result === "failed" ? "Not sent" : "Sending"} back="/" foot={<Btn href="/" replace>Done</Btn>}>
      <div className="flex flex-col items-center pt-6 text-center">
        <div className="grid h-28 place-items-center">{result === "confirmed" || result === "failed" ? <span className={`grid h-20 w-20 place-items-center rounded-full text-ink ${result === "failed" ? "bg-warn" : "bg-bone"}`}><Icon n={result === "failed" ? "close" : "check"} s={34} /></span> : <DotMark size={112} blinks={result === "pending"} />}</div>
        <p role="status" className="mt-6 break-all font-display text-3xl font-semibold">{result === "confirmed" ? `${what} sent` : result === "failed" ? "This transfer failed" : `${what} on its way`}</p>
        <p className="mt-2 text-mute">{result === "failed" ? "Nothing left your wallet." : result === "unknown" ? "Devnet is slow to confirm. Check Activity before you send again." : `To ${contact?.name ?? short(q.to)}`}</p>
        <a href={id ? explorer("tx", id) : explorer("address", wallet.address)} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-2 py-2 text-sm text-silver">See it on Solana Explorer<Icon n="out" s={15} /></a>
      </div>
      {result === "confirmed" && !contact && <form className="mt-8 rounded-[24px] border border-raised p-5" onSubmit={(e) => { e.preventDefault(); try { saveContact(name, q.to); } catch (x) { setFail((x as Error).message); } }}>
        <Field label="Save them as a contact" placeholder="Name" maxLength={30} autoComplete="off" value={name} onChange={(e) => { setName(e.target.value); setFail(""); }} side={<Chip onClick={() => { try { saveContact(name, q.to); } catch (x) { setFail((x as Error).message); } }}>Save contact</Chip>} /><Fault>{fail}</Fault></form>}
      {result === "confirmed" && contact && !known && <p role="status" className="mt-6 text-center text-sm text-silver">Saved as {contact.name}.</p>}
    </Screen>
  );
}
