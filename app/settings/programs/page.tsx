"use client";
/** Who may change Talon's programs, and what is on its way. For those who may: new versions to approve or decline, and passing control on. */
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Deciders, ProposalCard, titles } from "@/components/council";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { Avatar, Btn, Fault, Field, Icon, Loading, Notice, Screen, Sheet } from "@/components/ui";
import { useSteps } from "@/lib/back";
import { livePrograms, type Upload } from "@/lib/chain";
import { PROGRAMS, PROGRAM_NAMES, fingerprint, newsOf, type ProgramName } from "@/lib/programs";
import { arrange, ready, useUpdates } from "@/lib/updates";
import { unlock, type Stored } from "@/lib/vault";
import { actOnVault } from "@/lib/vault-client";
import { short, useWallets } from "@/lib/wallet";

export default function Page() { return <Gate>{(wallet) => <Programs key={wallet.address} wallet={wallet} />}</Gate>; }
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Programs({ wallet }: { wallet: Stored }) {
  const { step, go, back, home } = useSteps<"home" | "move">("home");
  // Whoever proposes something can send a link to it: nobody has to find it among others.
  const number = Number(useSearchParams().get("n")) || undefined;
  const { value, error, refresh } = useUpdates(wallet.address, true, number); const [live, setLive] = useState<ProgramName[] | null>(null); const [note, setNote] = useState("");
  const look = useCallback(() => livePrograms().then(setLive, () => {}), []);
  useEffect(() => { void look(); }, [look]);
  // A new version starts working a moment after it goes live.
  const done = async (text: string) => { setNote(text); if (step !== "home") home(); await pause(2500); await Promise.all([refresh(), look()]); };
  if (!value) return <Screen title="Program updates" back="/settings">{error ? <p className="text-mute">{error}</p> : <Loading rows={3} label="Asking Solana" />}</Screen>;
  const { mine, uploads, council, proposals } = value, waiting = ready(value), others = uploads.filter((u) => !waiting.some((w) => w.address === u.address)), coming = [...waiting.map((u) => u.program), ...proposals.map((p) => p.change?.kind === "update" && p.change.program)];
  const { shown, hidden } = arrange(value, number);
  const intro = mine.length ? `Talon's ${titles(mine)} ${mine.length > 1 ? "programs" : "program"} on Solana can't change without this wallet. New versions wait here until you approve them.`
    : council?.has.length ? `Nobody can change Talon's ${titles(council.has)} ${council.has.length > 1 ? "programs" : "program"} on Solana alone.${proposals.length ? "" : " Nothing is on its way."}`
    : "Another key controls Talon's programs, so there is nothing for this wallet to approve.";
  return (
    <Screen title="Program updates" back="/settings">
      <p className="mb-4 text-silver">{intro}</p>
      {note && <p role="status" className="mb-4 px-1 text-sm text-silver">{note}</p>}
      <div className="space-y-3">{shown.map((p) => <ProposalCard key={p.index} wallet={wallet} updates={value} proposal={p} done={done} />)}{hidden > 0 && <p className="px-1 text-sm text-mute">{hidden} more {hidden > 1 ? "were" : "was"} proposed. If you miss one, ask whoever proposed it for a link.</p>}{waiting.map((u) => <UploadCard key={u.address} wallet={wallet} upload={u} done={done} />)}{mine.length > 0 && others.map((u) => <UploadCard key={u.address} wallet={wallet} upload={{ ...u, program: null }} done={done} />)}</div>
      <ul className="mt-3 divide-y divide-line/60 rounded-[24px] bg-panel px-5">{PROGRAM_NAMES.map((name) => (
        <li key={name} className="flex items-center gap-4 py-4"><span className="min-w-0 flex-1"><span className="block font-medium">{PROGRAMS[name].title}</span><span className="block text-sm text-mute">{PROGRAMS[name].what}</span></span>
          <span className="shrink-0 text-sm text-mute">{live === null ? "Checking…" : live.includes(name) ? "Up to date" : coming.includes(name) ? "Update waiting" : "Update coming"}</span></li>
      ))}</ul>
      {council && <Deciders council={council} wallet={wallet} />}
      {mine.length > 0 && <div className="mt-3 space-y-3"><Notice quiet>Keep this wallet&apos;s backup in two places. Without it, nobody can update {mine.length > 1 ? "these programs" : "this program"} again.</Notice><Btn kind="ghost" onClick={() => { setNote(""); go("move"); }}>Move control to another wallet</Btn></div>}
      {step === "move" && <Move wallet={wallet} programs={mine} close={back} done={done} />}
    </Screen>
  );
}

function UploadCard({ wallet, upload, done }: { wallet: Stored; upload: Upload; done: (note: string) => Promise<void> }) {
  const [answer, setAnswer] = useState<"" | "approve" | "decline">(""); const { program, address, given } = upload, title = program ? PROGRAMS[program].title : "";
  const holder = (open: () => Promise<Uint8Array>) => [{ vault: wallet, open }];
  return (
    <section aria-label={program ? `New version: ${title}` : "Unknown upload"} className="rounded-[24px] border border-raised p-5">
      <p className="flex justify-between text-sm text-mute"><span>{program ? "New version" : "Unknown upload"}</span><span>{Math.round(upload.size / 1024)} KB</span></p>
      {program ? <>
        <p className="mt-1 text-lg font-medium">{title}</p>
        {newsOf(program) && <p className="mt-1 text-silver">{newsOf(program)}</p>}
        <p className="mt-2 flex items-start gap-2 text-sm text-silver"><span className="mt-0.5"><Icon n="check" s={16} /></span>Matches this version of Talon, byte for byte.</p>
        <p className="mt-2 text-sm text-mute">Fingerprint <span className="font-mono">{fingerprint(program).slice(0, 8)}…{fingerprint(program).slice(-8)}</span></p>
      </> : <p className="mt-1 text-silver">This isn&apos;t a version that Talon expects, so it can&apos;t be approved. Decline it unless you know what it is.</p>}
      <div className="mt-4">{answer === "approve" && program
        ? <Sign wallet={wallet} label="Approve and put it live" back={() => setAnswer("")} act={async (open) => { await actOnVault({ type: "approveUpdate", program, upload: address }, holder(open), given); await done(`The new ${title.toLowerCase()} program is live.`); }} />
        : answer === "decline"
          ? <Sign wallet={wallet} label="Decline and delete it" back={() => setAnswer("")} act={async (open) => { await actOnVault({ type: "declineUpdate", upload: address }, holder(open)); await done("Declined. Nothing changed."); }} />
          : <div className={program ? "grid grid-cols-2 gap-2" : ""}><Btn kind="ghost" onClick={() => setAnswer("decline")}>Decline</Btn>{program && <Btn onClick={() => setAnswer("approve")}>Approve</Btn>}</div>}</div>
    </section>
  );
}

/** Both wallets sign, so control can't go to one that doesn't work. */
function Move({ wallet, programs, close, done }: { wallet: Stored; programs: ProgramName[]; close: () => void; done: (note: string) => Promise<void> }) {
  const others = useWallets().filter((w) => w.address !== wallet.address); const [to, setTo] = useState(""); const [pw, setPw] = useState("");
  const next = others.find((w) => w.address === to);
  return (
    <Sheet title="Move control" close={close}>
      <div className="space-y-4 pb-2">
        <p className="text-silver">{others.length ? "The wallet you choose will approve updates from now on. This one no longer can." : "Add the other wallet to this phone first, under Wallets. It signs too, to show that it works."}</p>
        {others.length > 0 && <div role="radiogroup" aria-label="Which wallet">{others.map((w) => (
          <button key={w.address} type="button" role="radio" aria-checked={w.address === to} onClick={() => setTo(w.address)} className="flex w-full items-center gap-3 py-2.5 text-left"><Avatar address={w.address} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{w.name}</span><span className="block font-mono text-sm text-mute">{short(w.address)}</span></span><span className={`grid h-6 w-6 place-items-center rounded-full ${w.address === to ? "bg-bone text-ink" : "border border-raised"}`}>{w.address === to && <Icon n="check" s={14} />}</span></button>
        ))}</div>}
        {next && !next.backedUp && <Fault>Test {next.name}&apos;s backup first: without it, nobody could update these programs again.</Fault>}
        {next?.backedUp && <><Field label={`Password of ${next.name}`} type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
          <Sign wallet={wallet} label="Move control" disabled={!pw} act={async (open) => { await actOnVault({ type: "moveControl", programs }, [{ vault: wallet, open }, { vault: next, open: () => unlock(next, pw) }]); await done(`${next.name} controls them now.`); }} /></>}
      </div>
    </Sheet>
  );
}
