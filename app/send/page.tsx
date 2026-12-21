"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Activate, Gate } from "@/components/gate";
import { HealthNotice } from "@/components/health";
import { Scanner, type Scanned } from "@/components/scanner";
import { AddressBlock, Btn, Field, Fingerprint, Header, Icon, Notice } from "@/components/ui";
import { NETWORK_FEE, isAddress } from "@/lib/account";
import { waitFor } from "@/lib/chain";
import { isSolName, resolveName } from "@/lib/names";
import { lookalike, saveContact, useContacts } from "@/lib/contacts";
import { hasPasskey, openWithPasskey } from "@/lib/passkey";
import { useHidden } from "@/lib/hidden";
import { formatUnits, parseUnits } from "@/lib/units";
import { unlock, type Stored } from "@/lib/vault";
import { checkTransfer, explorer, matches, quote, sendSigned, short, signTransfer, sol, useTokens, useWalletState, type Change, type Quote, type Signed } from "@/lib/wallet";
const TTL = 110; // A little less than the 300 slots the signature allows.
export default function Page() { return <Gate>{(wallet) => <Send wallet={wallet} />}</Gate>; }
function Send({ wallet }: { wallet: Stored }) {
  const state = useWalletState(wallet.address), held = useTokens(wallet.address), contacts = useContacts(), hidden = useHidden();
  const [asset, setAsset] = useState(""); const [typed, setTo] = useState(""); const [amt, setAmt] = useState(""); const [scan, setScan] = useState(false);
  const [q, setQ] = useState<Quote | null>(null); const [left, setLeft] = useState(TTL); const [pw, setPw] = useState(""); const [usePw, setUsePw] = useState(false);
  const [busy, setBusy] = useState(""); const [fail, setFail] = useState(""); const [finger, setFinger] = useState(false);
  const [sent, setSent] = useState<string | null>(null); const [result, setResult] = useState<"pending" | "confirmed" | "failed" | "unknown">("pending");
  const [name, setName] = useState(""); const [nameFail, setNameFail] = useState("");
  const signing = useRef(false);
  const [checked, setChecked] = useState<{ signed: Signed; changes: Change[]; ok: boolean } | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    setAsset(query.get("asset") ?? ""); setTo(query.get("to") ?? ""); setScan(query.has("scan")); setFinger(hasPasskey(wallet.address));
  }, [wallet.address]);
  const token = held.value?.find((t) => t.mint === asset);
  const symbol = token?.symbol ?? "SOL", decimals = token?.decimals ?? 9;
  const balance = asset ? token?.amount : state.value && BigInt(state.value.sendable);
  // A .sol name is looked up as it is typed, and only its owner is ever sent to.
  const named = isSolName(typed), solName = typed.trim().toLowerCase();
  const [lookup, setLookup] = useState<{ name: string; address?: string; error?: string } | null>(null);
  useEffect(() => {
    if (!named) return setLookup(null);
    setLookup(null);
    const t = setTimeout(() => resolveName(solName).then((address) => setLookup({ name: solName, address }), (e) => setLookup({ name: solName, error: (e as Error).message })), 350);
    return () => clearTimeout(t);
  }, [named, solName]);
  const to = named ? (lookup?.name === solName && lookup.address) || "" : typed;
  const units = parseUnits(amt, decimals), contact = contacts.find((c) => c.address === to), twin = isAddress(to) ? lookalike(to, contacts) : undefined;
  const err = to && !isAddress(to) ? "Enter a valid Solana address." : to === wallet.address ? "That's your own address." : amt && units === null ? `Enter an amount in ${symbol}.` : balance !== undefined && units && units > balance ? "That's more than your balance." : "";
  const ready = !!to && !!units && !err && !!state.value?.active && balance !== undefined && !busy;
  useEffect(() => {
    if (!q) return;
    const end = Date.now() + TTL * 1000; setLeft(TTL);
    const i = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 500);
    return () => clearInterval(i);
  }, [q]);
  useEffect(() => { if (sent) waitFor(sent).then(setResult, () => setResult("unknown")); }, [sent]);
  const scanned = (s: Scanned) => { setScan(false); setTo(s.address); if (s.amount) setAmt(s.amount); setAsset(s.mint ?? ""); };
  const review = async () => { setBusy("Checking…"); setFail(""); try { setQ(await quote(wallet, to, units!, token)); } catch (e) { setFail((e as Error).message); } setBusy(""); };
  // Sign, then ask Solana what it would do, then send only if that is what was reviewed.
  const sign = async (open: () => Promise<Uint8Array>) => {
    if (signing.current) return; signing.current = true; setBusy("Signing…"); setFail("");
    try { const signed = await signTransfer(wallet, q!, open); setPw(""); setBusy("Checking with Solana…"); const changes = await checkTransfer(signed); setChecked({ signed, changes, ok: matches(q!, changes) }); } catch (e) { setFail((e as Error).message); }
    setBusy(""); signing.current = false;
  };
  const send = async () => {
    if (signing.current || !checked?.ok) return; signing.current = true; setBusy("Sending…"); setFail("");
    try { const id = await sendSigned(wallet, checked.signed); if (!id) setResult("confirmed"); setSent(id ?? ""); } catch (e) { setFail((e as Error).message); }
    setBusy(""); signing.current = false;
  };
  const back = () => { setQ(null); setChecked(null); setPw(""); setFail(""); };
  const delta = (text: string | undefined, decimals: number, symbol: string) => { const v = BigInt(text ?? "0"); return v === 0n ? null : `${v > 0n ? "+" : "−"}${formatUnits(v < 0n ? -v : v, decimals)} ${symbol}`; };
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  if (sent !== null && q) { const what = `${formatUnits(q.lamports, q.decimals)} ${q.symbol}`; return (
    <main><Header title={result === "confirmed" ? "Sent" : "Sending"} /><div className="px-5"><div className={`grid h-16 w-16 place-items-center rounded-full ${result === "failed" ? "bg-warn text-ink" : "bg-bone text-ink"}`}><Icon n={result === "confirmed" ? "check" : "clock"} s={26} /></div>
      <p role="status" className="mt-6 font-display text-3xl font-semibold">{result === "confirmed" ? `${what} sent` : result === "failed" ? "This transfer failed" : `${what} on its way`}</p>
      <p className="mt-2 text-mute">{result === "confirmed" ? "Confirmed on Solana devnet, signed by your Falcon key." : result === "failed" ? "Nothing left your wallet." : result === "unknown" ? "Devnet is slow to confirm. Check Activity before you send again." : "The network is confirming it."}</p>
      {result === "confirmed" && !contact && <div className="mt-6 rounded-[28px] border border-line p-5"><Field label={`Save ${short(q.to)} as a contact`} placeholder="Name" maxLength={30} value={name} onChange={(e) => { setName(e.target.value); setNameFail(""); }} />{nameFail && <p role="alert" className="mt-2 text-sm text-warn">{nameFail}</p>}<div className="mt-3"><Btn kind="ghost" disabled={!name.trim()} onClick={() => { try { saveContact(name, q.to); } catch (e) { setNameFail((e as Error).message); } }}>Save contact</Btn></div></div>}
      {result === "confirmed" && contact && name && <p className="mt-6 text-sm text-silver">Saved as {contact.name}.</p>}
      <div className="mt-8 space-y-2"><Btn href="/">Back to wallet</Btn><a href={sent ? explorer("tx", sent) : explorer("address", wallet.address)} target="_blank" rel="noreferrer" className="block py-3 text-center text-sm text-silver">See it on Solana Explorer</a></div></div></main>
  ); }
  return (
    <main>
      {scan && <Scanner onClose={() => setScan(false)} onScan={scanned} />}
      <Header title={q ? "Review" : "Send"} back />
      <div className="px-5">
        <HealthNotice address={wallet.address} />
        {!q ? (<>
          {state.value && !state.value.active && <div className="mb-4"><Activate wallet={wallet} state={state.value} done={state.refresh} /></div>}
          {!!held.value?.length && <div role="group" aria-label="What to send" className="mb-3 flex gap-2 overflow-x-auto">{[{ mint: "", symbol: "SOL" }, ...held.value.filter((t) => !hidden.includes(t.mint) || t.mint === asset)].map((t) => <button key={t.mint} aria-pressed={asset === t.mint} onClick={() => { setAsset(t.mint); setAmt(""); }} className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${asset === t.mint ? "bg-bone text-ink" : "bg-panel text-silver"}`}>{t.symbol}</button>)}</div>}
          <label className="block rounded-[28px] card p-5 text-sm font-medium">Amount
            <div className="mt-1 flex items-baseline gap-2">
              <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" placeholder="0" className="w-full min-w-0 bg-transparent font-display text-6xl font-semibold text-bone outline-none placeholder:text-bone/30" />
              <span className="whitespace-nowrap font-display text-2xl">{symbol}</span></div></label>
          <p className="mb-6 mt-3 flex justify-between px-1 text-sm text-mute"><span>{balance !== undefined ? `Available ${formatUnits(balance, decimals)} ${symbol}` : asset && held.value ? "You don't hold this token" : state.error || held.error || "Loading balance…"}</span><button onClick={() => setAmt(formatUnits(balance ?? 0n, decimals).replace(/\s/g, ""))} className="text-silver">Use max</button></p>
          {token && !token.known && <div className="mb-4"><Notice>This token is unverified. Anyone can make one and call it anything.</Notice></div>}
          <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Field label="Recipient" value={typed} onChange={(e) => setTo(e.target.value.trim())} placeholder="Address or name.sol" spellCheck={false} autoCapitalize="none" autoCorrect="off" autoComplete="off" /></div><button onClick={() => setScan(true)} aria-label="Scan a QR code" className="grid h-[54px] w-[54px] shrink-0 place-items-center rounded-2xl bg-panel"><Icon n="scan" /></button></div>
          {named && <p role="status" className="mt-3 flex items-center gap-2 px-1 text-sm">{lookup?.address ? <><Fingerprint address={lookup.address} size={22} /><span className="text-silver">{lookup.name} is <span className="font-mono">{short(lookup.address)}</span></span></> : <span className={lookup?.error ? "text-warn" : "text-mute"}>{lookup?.error ?? "Looking up the name…"}</span>}</p>}
          {contacts.length > 0 ? <div aria-label="Contacts" role="group" className="mt-3 flex gap-2 overflow-x-auto">{contacts.map((c) => <button key={c.address} aria-pressed={c.address === to} onClick={() => setTo(c.address)} className={`flex shrink-0 items-center gap-2 rounded-full py-1.5 pl-2 pr-4 text-sm ${c.address === to ? "bg-bone text-ink" : "bg-panel"}`}><Fingerprint address={c.address} size={24} className={c.address === to ? "text-ink" : "text-silver"} />{c.name}</button>)}</div> : <p className="mt-3 px-1 text-sm text-mute"><Link href="/contacts" className="text-silver">Add contacts</Link> to send without pasting.</p>}
          {twin && <div className="mt-4"><Notice>This looks like {twin.name}&apos;s address, but it&apos;s a different one. Check every character.</Notice></div>}
          {(err || fail) && <p role="alert" className="mt-3 text-sm text-warn">{err || fail}</p>}
          <div className="mt-8"><Btn disabled={!ready} onClick={review}>{busy || "Review"}</Btn></div>
        </>) : (<>
          <div className="rounded-[28px] card p-5"><p className="text-sm font-medium">You send</p>
          <p className="break-all font-display text-5xl font-semibold leading-tight">{formatUnits(q.lamports, q.decimals)}<span className="ml-2 text-2xl">{q.symbol}</span></p></div>
          <dl className="mt-6 divide-y divide-line rounded-[28px] bg-panel px-5 text-[15px]">
            <div className="py-4"><div className="mb-3 flex items-center justify-between"><dt className="text-mute">To {contact ? <span className="font-medium text-bone">{contact.name}</span> : named && <span className="font-medium text-bone">{solName}</span>}</dt><Fingerprint address={q.to} size={48} /></div><dd><AddressBlock address={q.to} /></dd></div>
            {!!q.token?.rent && <div className="flex justify-between gap-4 py-4"><dt className="text-mute">Opening their {q.symbol} account</dt><dd className="whitespace-nowrap">{sol(Number(q.token.rent))} SOL</dd></div>}
            <div className="flex justify-between py-4"><dt className="text-mute">Network fee</dt><dd>{sol(Number(NETWORK_FEE))} SOL</dd></div>
            <div className="py-4"><div className="flex justify-between"><dt className="text-mute">Expires in</dt><dd className={left === 0 ? "text-warn" : ""}>{mm}</dd></div>
              <div className="mt-3 h-1 rounded-full bg-line"><div className="h-1 rounded-full bg-bone transition-all duration-500 ease-linear" style={{ width: `${(left / TTL) * 100}%` }} /></div></div>
          </dl>
          {twin && <div className="mt-4"><Notice>This looks like {twin.name}&apos;s address, but it&apos;s a different one.</Notice></div>}
          <p className="mb-5 mt-4 text-sm text-mute">{left === 0 ? "This request expired. Edit and review again." : checked ? "Once sent, it can't be undone." : "Check every character of the address. Solana checks it next, before anything moves."}</p>
          {checked ? (<>
            <section aria-label="What Solana says will happen" className="rounded-[28px] border border-line p-5">
              <p className="flex items-center gap-2 text-sm font-medium"><Icon n="check" s={16} />Solana checked it. Nothing has moved yet.</p>
              <dl className="mt-3 space-y-2 text-[15px]">{checked.changes.map((c) => { const rows = [delta(c.units, q.decimals, q.symbol), delta(c.lamports, 9, "SOL")].filter(Boolean); return rows.length ? <div key={c.who} className="flex justify-between gap-4"><dt className="text-mute">{c.who === "you" ? "Your wallet" : contact ? `${contact.name}'s wallet` : "Their wallet"}</dt><dd className="text-right">{rows.map((r) => <span key={r} className="block">{r}</span>)}</dd></div> : null; })}</dl>
            </section>
            {!checked.ok && <div className="mt-4"><Notice>Solana&apos;s answer doesn&apos;t match what you reviewed, so Talon won&apos;t send it. Nothing was sent.</Notice></div>}
            {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
            <div className="mt-6 space-y-2"><Btn disabled={!checked.ok || left === 0 || !!busy} onClick={send}>{busy || "Send now"}</Btn><Btn kind="ghost" disabled={!!busy} onClick={back}>Cancel</Btn></div>
          </>) : (<>
          {(!finger || usePw) && <Field label="Wallet password" type="password" autoComplete="current-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} />}
          {fail && <p role="alert" className="mt-3 text-sm text-warn">{fail}</p>}
          <div className="mt-6 space-y-2">
            {finger && !usePw ? <><Btn disabled={left === 0 || !!busy} onClick={() => sign(() => openWithPasskey(wallet))}><Icon n="finger" />{busy || "Sign with fingerprint"}</Btn><Btn kind="ghost" disabled={!!busy} onClick={() => { setUsePw(true); setFail(""); }}>Use password</Btn></>
              : <Btn disabled={left === 0 || !pw || !!busy} onClick={() => sign(() => unlock(wallet, pw))}>{busy || "Sign and check"}</Btn>}
            <Btn kind="ghost" disabled={!!busy} onClick={back}>Edit</Btn></div>
          </>)}
        </>)}
      </div>
    </main>
  );
}
