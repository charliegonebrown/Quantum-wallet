"use client";
import { useState } from "react";
import { AddressBlock, Avatar, Btn, Chip, Coin, Icon, Loading, Sheet } from "@/components/ui";
import { useSteps } from "@/lib/back";
import { useContacts } from "@/lib/contacts";
import { copyText } from "@/lib/copy";
import { vaultOf } from "@/lib/history";
import { DOTS, usePrivate } from "@/lib/private";
import { brief, formatUnits } from "@/lib/units";
import { explorer, short, sol, useWallets, type Tx } from "@/lib/wallet";

const DAY = 86_400_000;
/** Today, Yesterday, or the date. */
function day(time: number | null) {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const date = new Date(time ? time * 1000 : Date.now()), back = Math.round((start(new Date()) - start(date)) / DAY);
  return back <= 0 ? "Today" : back === 1 ? "Yesterday" : date.toLocaleDateString(undefined, { day: "numeric", month: "long", ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
}
const clock = (time: number | null) => (time ? new Date(time * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "Just now");
const icon = (t: Tx) => (/vault/i.test(t.label) ? "vault" : /stak/i.test(t.label) ? "stake" : t.label === "Wrote a note" ? "pen" : t.kind === "sent" ? "send" : t.kind === "received" ? "receive" : t.label.startsWith("App") ? "link" : "coins");
const sign = (units: bigint) => (units < 0n ? "−" : "+"), size = (units: bigint) => (units < 0n ? -units : units);

/** The names people gave to addresses: contacts, their other wallets, and their vault. */
function useNames(address: string) {
  const contacts = useContacts(), wallets = useWallets();
  return (peer?: string) => peer && (contacts.find((c) => c.address === peer)?.name ?? wallets.find((w) => w.address === peer)?.name ?? (peer === vaultOf(address) ? "your vault" : undefined));
}

/** The wallet's activity, by day. Tap one for all of it. */
export function ActivityList({ address, txs, error, most, days = true, empty = "Nothing yet. What you send and receive shows here." }: { address: string; txs?: Tx[]; error?: string; most?: number; days?: boolean; empty?: string }) {
  const { step, go, back } = useSteps<"list" | "one">("list"); const [open, setOpen] = useState<Tx | null>(null);
  const hide = usePrivate(), nameOf = useNames(address);
  if (!txs) return error ? <p className="py-3 text-sm text-mute">{error}</p> : <Loading rows={most ?? 5} label="Loading activity" />;
  const shown = txs.slice(0, most);
  if (!shown.length) return <p className="py-3 text-sm text-mute">{empty}</p>;
  // The one that is open, as it is now: it may have become final since.
  const one = open && (txs.find((t) => t.id === open.id) ?? open);
  return (<>
    {shown.map((t, i) => {
      const title = day(t.time), who = nameOf(t.peer), sent = t.units !== null && t.units < 0n;
      return (
        <div key={t.id}>
          {days && (i === 0 || day(shown[i - 1].time) !== title) && <h2 className="pb-1 pt-5 text-sm text-mute">{title}</h2>}
          <button onClick={() => { setOpen(t); go("one"); }} className="flex w-full items-center gap-3 py-3 text-left">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-panel"><Icon n={icon(t)} s={19} /></span>
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.label}</span>
              <span className="block truncate text-sm text-mute">{t.status === "pending" ? "Confirming" : t.peer && t.kind !== "other" ? <>{t.kind === "sent" ? "To " : "From "}{who ?? <span className="font-mono text-[13px]">{short(t.peer)}</span>}</> : days ? clock(t.time) : `${title}, ${clock(t.time)}`}</span></span>
            {t.units !== null && <span className={`shrink-0 text-right font-medium ${sent ? "" : "text-bone"}`}>{hide ? DOTS : `${sign(t.units)}${brief(size(t.units), t.decimals)}`} <span className="font-normal text-mute">{t.token}</span></span>}
          </button>
        </div>
      );
    })}
    {step === "one" && one && <Details t={one} who={nameOf(one.peer)} close={back} />}
  </>);
}

function Details({ t, who, close }: { t: Tx; who?: string; close: () => void }) {
  const [copied, setCopied] = useState(false); const out = t.units !== null && t.units < 0n;
  const rows: [string, React.ReactNode][] = [
    ["Status", t.status === "pending" ? "Confirming" : "Done"],
    ["Date", t.time ? new Date(t.time * 1000).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Just now"],
    ...(t.rent ? [["Opening their account", `${sol(t.rent)} SOL`] as [string, string]] : []),
    ...(t.fee ? [["Network fee", `${sol(t.fee)} SOL`] as [string, string]] : []),
    ...(t.note ? [[t.label.startsWith("Asked") ? "Amount" : "Note", <span key="n" className="break-words">{t.note}</span>] as [string, React.ReactNode]] : []),
  ];
  return (
    <Sheet title={t.label} close={close}>
      <div className="space-y-4 pb-2">
        {t.units !== null && <div className="flex items-center gap-3"><Coin mint={t.mint ?? "SOL"} symbol={/…|collectible/.test(t.token) ? undefined : t.token} size={48} /><p className="min-w-0 break-all font-display text-[32px] font-semibold leading-tight">{sign(t.units)}{formatUnits(size(t.units), t.decimals)} <span className="text-lg text-silver">{t.token}</span></p></div>}
        {t.peer && <div className="rounded-2xl bg-ink p-4"><div className="mb-2 flex items-center gap-2.5"><Avatar address={t.peer} size={32} /><span className="min-w-0 flex-1 truncate font-medium">{out || t.kind === "sent" ? "To " : "From "}{who ?? "this address"}</span><Chip onClick={async () => setCopied(await copyText(t.peer!))}>{copied ? "Copied" : "Copy"}</Chip></div><AddressBlock address={t.peer} /></div>}
        <dl className="divide-y divide-line/60 rounded-2xl bg-ink px-4">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3"><dt className="shrink-0 text-mute">{k}</dt><dd className="min-w-0 text-right">{v}</dd></div>)}</dl>
        {t.peer && t.kind === "sent" && !t.mint && <Btn href={`/send?to=${t.peer}`} replace>Send again</Btn>}
        {t.peer && !who && <Btn kind="ghost" href={`/contacts?add=${t.peer}`} replace><Icon n="person" />Save as a contact</Btn>}
        <a href={explorer("tx", t.id)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 py-2 text-sm text-silver">See it on Solana Explorer<Icon n="out" s={15} /></a>
      </div>
    </Sheet>
  );
}
