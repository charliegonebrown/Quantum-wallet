"use client";
/** One token: how much there is, what to do with it, and what happened to it. SOL when no mint is named. */
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ActivityList } from "@/components/activity-list";
import { Big, DotChart, type Point } from "@/components/balance-card";
import { Gate } from "@/components/gate";
import { Row, Section } from "@/components/settings";
import { Coin, Icon, Notice, Pills, Screen } from "@/components/ui";
import { Link } from "@/components/link";
import { readMint } from "@/lib/chain";
import { copyText } from "@/lib/copy";
import { setHidden, useHidden } from "@/lib/hidden";
import { usePrivate } from "@/lib/private";
import type { Stored } from "@/lib/vault";
import { setWatched, useWatched } from "@/lib/watched";
import { explorer, short, sol, useHistory, useTokens, useWalletState } from "@/lib/wallet";

const RANGES = { "1D": 1, "1W": 7, "1M": 30, All: 0 } as const;
type Range = keyof typeof RANGES;
export default function Page() { return <Gate>{(wallet) => <Token wallet={wallet} />}</Gate>; }

function Token({ wallet }: { wallet: Stored }) {
  const mint = useSearchParams().get("mint") ?? "";
  const state = useWalletState(wallet.address), held = useTokens(wallet.address), activity = useHistory(wallet.address, 30), hide = usePrivate();
  const hidden = useHidden(), watched = useWatched(); const [range, setRange] = useState<Range>("All"); const [point, setPoint] = useState<Point | null>(null); const [copied, setCopied] = useState(false);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof readMint>>>(null);
  const token = held.value?.find((t) => t.mint === mint);
  useEffect(() => { if (mint && held.value && !token) readMint(mint).then(setInfo, () => {}); }, [mint, held.value, token]);
  const about = token ?? info, name = !mint ? "Solana" : about ? (about.known ? about.name : about.symbol) : "Token", symbol = !mint ? "SOL" : about?.known ? about.symbol : "";
  const txs = useMemo(() => activity.value?.filter((t) => (mint ? t.mint === mint : !t.mint)), [activity.value, mint]);
  const units = !mint ? state.value && BigInt(state.value.spendable) : held.value && (token?.amount ?? 0n);
  const actions = [[`/send${mint ? `?asset=${mint}` : ""}`, "send", "Send"], ["/receive", "receive", "Receive"], ...(mint ? [] : [["/stake", "stake", "Stake"]])];
  return (
    <Screen title={name} back="/">
      <div className="flex flex-col items-center pb-6 pt-2 text-center"><Coin mint={mint || "SOL"} symbol={mint ? (about?.known ? about.symbol : undefined) : "SOL"} size={64} />
        <div className="mt-4"><Big units={point ? BigInt(Math.round(point.value)) : units} decimals={mint ? about?.decimals ?? 0 : 9} symbol={symbol} most={9} /></div>
        {point && <p className="mt-2 text-sm text-mute">{new Date(point.time * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}</div>
      {!mint && <div className="mb-6"><DotChart txs={activity.value} now={state.value?.spendable} days={RANGES[range]} rows={11} blank={hide} onPoint={setPoint} /><div className="mt-4 flex justify-center"><Pills label="Time shown" options={Object.keys(RANGES) as Range[]} value={range} onChange={setRange} /></div></div>}
      <nav aria-label="Actions" className={`grid gap-2 ${mint ? "grid-cols-2" : "grid-cols-3"}`}>{actions.map(([href, icon, label]) => <Link key={href} href={href} className="flex flex-col items-center gap-2 rounded-[22px] bg-panel pb-3 pt-4 text-sm font-medium active:bg-raised"><Icon n={icon} s={22} />{label}</Link>)}</nav>
      {about && !about.known && <div className="mt-4"><Notice>Talon doesn&apos;t know this token. Anyone can make one and call it anything, so don&apos;t trust a link or a price that comes with it.</Notice></div>}
      <h2 className="mt-8 font-display text-xl font-semibold">Activity</h2>
      <ActivityList address={wallet.address} txs={txs} error={activity.error} most={8} days={false} empty={`Nothing with ${mint ? "this token" : "SOL"} yet.`} />
      {mint ? (
        <Section title="About this token">
          <Row icon={copied ? "check" : "copy"} label={copied ? "Address copied" : "Copy its address"} value={<span className="font-mono">{short(mint)}</span>} onClick={async () => { if (await copyText(mint)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }} />
          {token ? <Row icon={hidden.includes(mint) ? "eye" : "eyeOff"} label={hidden.includes(mint) ? "Show on the home screen" : "Hide from the home screen"} onClick={() => setHidden(mint, !hidden.includes(mint))} />
            : <Row icon={watched.includes(mint) ? "eyeOff" : "eye"} label={watched.includes(mint) ? "Stop watching" : "Watch on the home screen"} onClick={() => setWatched(mint, !watched.includes(mint))} />}
          <Row icon="globe" label="See it on Solana Explorer" href={explorer("address", mint)} />
        </Section>
      ) : state.value?.active && <p className="mt-6 text-sm text-mute">Solana also keeps {sol(state.value.deposit)} SOL as this account&apos;s deposit, on top of the balance here.</p>}
    </Screen>
  );
}
