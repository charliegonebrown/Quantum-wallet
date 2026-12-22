"use client";
import type { TransactionInstruction } from "@solana/web3.js";
import { useEffect, useRef, useState } from "react";
import { Gate } from "@/components/gate";
import { LoadingScreen } from "@/components/loader";
import { Sign } from "@/components/sign";
import { Mark } from "@/components/mark";
import { Avatar, Btn, Fault, Icon, Notice } from "@/components/ui";
import { addSite, checkApp, importTransaction, isConnected, signApp } from "@/lib/app-client";
import type { AppChanges } from "@/lib/app-tx";
import { KNOWN } from "@/lib/token";
import { formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { NETWORK_FEE } from "@/lib/account";
import { deliver, short, type Signed } from "@/lib/wallet";

type Request = { origin: string; id: string; type: "connect" | "send"; address?: string; transaction?: string };

/** The window another site opens to ask Talon something. It answers only that site. */
export default function Page() {
  const [request, setRequest] = useState<Request | null>(null); const [alone, setAlone] = useState(false);
  useEffect(() => {
    if (!window.opener) return setAlone(true);
    const heard = (e: MessageEvent) => {
      const m = e.data;
      if (e.source !== window.opener || !m || m.talon !== "request" || typeof m.id !== "string" || !["connect", "send"].includes(m.type)) return;
      if (m.type === "send" && (typeof m.transaction !== "string" || m.transaction.length > 8000 || typeof m.address !== "string")) return;
      setRequest({ origin: e.origin, id: m.id, type: m.type, address: m.address, transaction: m.transaction });
    };
    addEventListener("message", heard);
    window.opener.postMessage({ talon: "ready" }, "*");
    return () => removeEventListener("message", heard);
  }, []);
  if (alone) return <main className="flex flex-1 flex-col items-center justify-center px-5 text-center"><Mark size={84} /><p className="mb-6 mt-6 text-silver">Apps open this page to ask Talon something. There&apos;s nothing to do here on its own.</p><Btn href="/">Go to wallet</Btn></main>;
  if (!request) return <main className="flex flex-1 flex-col"><LoadingScreen label="Waiting for the app…" /></main>;
  return <Gate>{(wallet) => <Answer wallet={wallet} request={request} />}</Gate>;
}

function Answer({ wallet, request }: { wallet: Stored; request: Request }) {
  const answered = useRef(false);
  const answer = (body: object) => {
    if (answered.current) return; answered.current = true;
    window.opener?.postMessage({ talon: "answer", id: request.id, ...body }, request.origin);
    setTimeout(() => window.close(), 300);
  };
  useEffect(() => {
    const leave = () => { if (!answered.current) window.opener?.postMessage({ talon: "answer", id: request.id, error: "You declined in Talon." }, request.origin); };
    addEventListener("pagehide", leave);
    return () => removeEventListener("pagehide", leave);
  }, [request]);
  const host = request.origin.replace(/^https?:\/\//, "");
  const site = (
    <div className="card rounded-[28px] p-5">
      <p className="text-sm text-silver">{request.type === "connect" ? "This site wants to connect" : "This site asks you to approve"}</p>
      <p className="mt-1 break-all font-display text-2xl font-semibold">{host}</p>
      {!request.origin.startsWith("https://") && <p className="mt-2 text-sm text-warn">Not a secure (https) site.</p>}
    </div>
  );
  return (
    <main className="safe-top flex-1 px-5 pb-8">
      <div className="mb-5 mt-1 flex items-center gap-2.5"><Mark size={28} /><span className="font-display text-lg font-semibold">Talon</span></div>
      {site}
      {request.type === "connect" ? <Connect wallet={wallet} answer={answer} origin={request.origin} /> : <Send wallet={wallet} request={request} answer={answer} />}
    </main>
  );
}

function Connect({ wallet, origin, answer }: { wallet: Stored; origin: string; answer: (b: object) => void }) {
  return (
    <>
      <div className="mt-3 flex items-center gap-3 rounded-[24px] bg-panel p-5"><Avatar address={wallet.address} /><div><p className="font-medium">{wallet.name ?? "Your wallet"}</p><p className="font-mono text-sm text-mute">{short(wallet.address)}</p></div></div>
      <ul className="mt-5 space-y-3 px-1 text-silver">
        <li className="flex gap-3"><span className="mt-0.5 shrink-0"><Icon n="check" s={18} /></span>It sees this wallet&apos;s address and balances.</li>
        <li className="flex gap-3"><span className="mt-0.5 shrink-0"><Icon n="check" s={18} /></span>It can ask you to approve transactions. Nothing moves unless you approve it here, in Talon.</li>
      </ul>
      <p className="mt-5 px-1 text-sm text-mute">Only connect to sites you trust. You can disconnect any time in Settings, under Connected apps.</p>
      <div className="mt-6 space-y-2"><Btn onClick={() => { addSite(origin, wallet.address); answer({ address: wallet.address }); }}>Connect</Btn><Btn kind="ghost" onClick={() => answer({ error: "You declined in Talon." })}>Cancel</Btn></div>
    </>
  );
}

function Send({ wallet, request, answer }: { wallet: Stored; request: Request; answer: (b: object) => void }) {
  const [ixs, setIxs] = useState<TransactionInstruction[] | null>(null); const [why, setWhy] = useState("");
  const [checked, setChecked] = useState<{ signed: Signed; changes: AppChanges } | null>(null);
  const [busy, setBusy] = useState(""); const [fail, setFail] = useState(""); const [sent, setSent] = useState(false);
  useEffect(() => {
    if (request.address !== wallet.address || !isConnected(request.origin, wallet.address)) return answer({ error: "not-connected" });
    importTransaction(wallet, Uint8Array.from(atob(request.transaction!), (c) => c.charCodeAt(0))).then(setIxs, (e) => setWhy((e as Error).message));
  }, [request, wallet]); // eslint-disable-line react-hooks/exhaustive-deps
  const approve = async () => {
    setBusy("Sending…"); setFail("");
    try {
      const signature = await deliver(checked!.signed.body, wallet.address, checked!.signed.digest);
      if (!signature) throw new Error("It was sent, but Talon lost the receipt. Check your activity.");
      setSent(true); answer({ signature });
    } catch (e) { setFail((e as Error).message); }
    setBusy("");
  };
  const symbol = (mint: string) => KNOWN[mint]?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
  const sign = (v: bigint, decimals: number, s: string) => `${v > 0n ? "+" : "−"}${formatUnits(v < 0n ? -v : v, decimals)} ${s}`;
  if (why) return (
    <div className="mt-4 space-y-4"><Notice>{why}</Notice><Btn kind="ghost" onClick={() => answer({ error: why })}>Close</Btn></div>
  );
  if (!ixs) return <p className="mt-6 text-mute" aria-busy="true">Reading the transaction…</p>;
  if (sent) return <p role="status" className="mt-6 flex items-center gap-2 font-display text-2xl font-semibold"><Icon n="check" />Sent</p>;
  if (!checked) return (
    <div className="mt-4 space-y-4">
      <p className="px-1 text-silver">Sign, and Talon asks Solana what this would do to your wallet. Nothing moves until you approve what it says.</p>
      <Sign wallet={wallet} label="Sign and check" doing="Signing and checking…" act={async (open) => { const signed = await signApp(wallet, ixs, open); setBusy("Checking…"); try { setChecked({ signed, changes: await checkApp(signed) }); } finally { setBusy(""); } }} back={() => answer({ error: "You declined in Talon." })} />
    </div>
  );
  const { changes } = checked, sol = BigInt(changes.sol);
  const rows = [...(sol !== 0n ? [sign(sol, 9, "SOL")] : []), ...changes.tokens.map((t) => sign(BigInt(t.change), t.decimals, symbol(t.mint)))];
  return (
    <div className="mt-4 space-y-4">
      <section aria-label="What Solana says will happen" className="rounded-[24px] border border-raised p-5">
        <p className="flex items-center gap-2 font-medium"><Icon n="check" s={18} />Solana checked it. Nothing has moved yet.</p>
        <dl className="mt-3 flex justify-between gap-4"><dt className="text-mute">Your wallet</dt><dd className="text-right">{rows.length ? rows.map((r) => <span key={r} className="block">{r}</span>) : "No change"}</dd></dl>
        <p className="mt-3 text-sm text-mute">Includes the {formatUnits(NETWORK_FEE, 9)} SOL network fee.</p>
      </section>
      {changes.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
      <Fault>{fail}</Fault>
      <Btn disabled={!!busy} onClick={approve}>{busy || "Approve"}</Btn>
      <Btn kind="ghost" disabled={!!busy} onClick={() => answer({ error: "You declined in Talon." })}>Reject</Btn>
    </div>
  );
}
