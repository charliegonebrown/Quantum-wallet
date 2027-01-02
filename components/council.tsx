"use client";
/** The wallets that decide about Talon's programs together: who they are, and what they were asked. Everyone can see it. Only they can answer. */
import { useState } from "react";
import { Sign } from "@/components/sign";
import { AddressBlock, Avatar, Btn, Icon, Notice, moment, span, useNow } from "@/components/ui";
import type { Proposal } from "@/lib/chain";
import { voters } from "@/lib/council";
import { PROGRAMS, fingerprint, newsOf, type ProgramName } from "@/lib/programs";
import { canDo, type Updates } from "@/lib/updates";
import type { Stored } from "@/lib/vault";
import { actOnVault } from "@/lib/vault-client";
import { short, useWallets } from "@/lib/wallet";

export const titles = (names: ProgramName[]) => names.map((n) => PROGRAMS[n].title.toLowerCase()).join(", ").replace(/, ([^,]+)$/, " and $1");

/** Who decides. A wallet of this device's goes by its name, and a tap shows its whole address. */
export function Deciders({ council, wallet }: { council: NonNullable<Updates["council"]>; wallet: Stored }) {
  const known = useWallets(), [whole, setWhole] = useState("");
  return (
    <section aria-label="Wallets that decide" className="mt-3 rounded-[24px] bg-panel px-5 py-4">
      <p className="text-sm text-mute">{council.needs} of these have to approve a change. Then it waits {span(council.waits)}, for everyone to see.</p>
      <ul className="mt-2">{voters(council).map((address) => (
        <li key={address}>
          <button type="button" aria-expanded={whole === address} onClick={() => setWhole(whole === address ? "" : address)} className="flex min-h-12 w-full items-center gap-3 text-left">
            <Avatar address={address} size={32} className="bg-raised" /><span className="min-w-0 flex-1 truncate font-medium">{known.find((w) => w.address === address)?.name ?? short(address)}</span>{address === wallet.address && <span className="text-sm text-mute">This wallet</span>}
          </button>
          {whole === address && <div className="pb-2 pl-11"><AddressBlock address={address} /></div>}
        </li>
      ))}</ul>
    </section>
  );
}

/** What a proposal is called, and what it does. Whoever comes in is shown whole: the two ends of an address can be made to look like another's. */
function about({ change }: Proposal): { kind: string; title: string; text: string; who?: [string, string][] } {
  switch (change?.kind) {
    case "update": return { kind: "New version", title: PROGRAMS[change.program].title, text: newsOf(change.program) ?? "" };
    case "take": return { kind: "Who decides", title: "These wallets, together", text: `Until now, ${short(change.from)} alone could change the ${titles(change.programs)} ${change.programs.length > 1 ? "programs" : "program"}. From then on, they decide.` };
    case "replace": return change.votes
      ? { kind: "Who decides", title: "One wallet for another", text: "", who: [["Will decide", change.next], ["Won't any more", change.old]] }
      : { kind: "Who uploads", title: "A new key for uploads", text: "It uploads and proposes new versions, and can't approve any.", who: [["From now on", change.next], ["Until now", change.old]] };
    case "discard": return { kind: "Clean-up", title: "An upload that isn't needed", text: "It is deleted, and its deposit goes back. No program changes.", who: [["Upload", change.upload]] };
  }
  return { kind: "Unknown change", title: "", text: "" };
}

type Answer = "approve" | "decline" | "stop" | "carryOut";
export function ProposalCard({ wallet, updates, proposal: p, done }: { wallet: Stored; updates: Updates; proposal: Proposal; done: (note: string) => Promise<void> }) {
  const [answer, setAnswer] = useState<Answer | null>(null), now = useNow(), { kind, title, text, who } = about(p), council = updates.council!;
  /** The program that somebody would lose the new version of, if this deletes an upload that is still to go live. */
  const wantedFor = updates.proposals.flatMap(({ change }) => (p.change?.kind === "discard" && change?.kind === "update" && change.upload === p.change.upload ? [change.program] : []))[0];
  const can = canDo(updates, p, wallet.address, now), left = p.from + 5 - now, open = p.state === "open", yes = p.approved.includes(wallet.address);
  const state = open ? `${p.approved.length} of ${council.needs} approved` : left > 0 ? `${span(left)} left` : "Ready";
  const last = { approve: p.approved.length + 1, decline: p.declined.length + 1, stop: p.stopped.length + 1, carryOut: 0 };
  const says: Record<Answer, { label: string; done: string }> = {
    approve: { label: "Approve", done: last.approve >= council.needs ? `Approved. It can go live after ${span(council.waits)}.` : "Approved. Another wallet has to approve it too." },
    decline: { label: "Decline", done: last.decline > voters(council).length - council.needs ? "Declined. Nothing changes." : "Declined. Another wallet has to decline it too, or it stays open." },
    stop: { label: "Stop it", done: last.stop >= council.needs ? "Stopped. Nothing changes." : "You want it stopped. Another wallet has to say so too." },
    carryOut: { label: p.change?.kind === "take" ? "Hand over" : "Put it live", done: p.change?.kind === "take" ? "These wallets decide from now on." : "Done. It is live." },
  };
  const act = async (how: Answer, key: () => Promise<Uint8Array>) => {
    const on = { council: council.address, index: p.index }, holder = [{ vault: wallet, open: key }];
    // Signed with what was read here, so it is void if a node said something else of it.
    if (how === "carryOut") await actOnVault({ type: "carryOut", ...on, change: p.change! }, holder, p.given);
    else await actOnVault({ type: "vote", ...on, vote: how }, holder, p.given);
    await done(says[how].done);
  };
  const button = (how: Answer, ghost?: boolean) => <Btn key={how} kind={ghost ? "ghost" : undefined} onClick={() => setAnswer(how)}>{says[how].label}</Btn>;
  const buttons = [...(can.decline ? [button("decline", true)] : []), ...(can.approve ? [button("approve")] : []), ...(can.stop ? [button("stop", true)] : []), ...(can.carryOut ? [button("carryOut")] : [])];
  return (
    <section aria-label={title ? `${kind}: ${title}` : kind} className="rounded-[24px] border border-raised p-5">
      <p className="flex justify-between gap-4 text-sm text-mute"><span>{kind}</span><span role="timer">{state}</span></p>
      {title && <p className="mt-1 text-lg font-medium">{title}</p>}
      {text && <p className="mt-1 text-silver">{text}</p>}
      {who?.map(([label, address]) => <div key={label} className="mt-3"><p className="mb-1 text-sm text-mute">{label}</p><AddressBlock address={address} /></div>)}
      {open && p.change?.kind === "replace" && updates.proposals.some((other) => other.state === "approved") && <p className="mt-3 text-sm text-silver">What is approved already can still happen after this. If you don&apos;t want it, stop it first.</p>}
      {wantedFor && <p className="mt-3 text-sm text-silver">The new {titles([wantedFor])} program is in it, which was proposed too. Without it, that can&apos;t go live.</p>}
      {p.change?.kind === "update" && <p className="mt-2 flex items-start gap-2 text-sm text-silver"><span className="mt-0.5"><Icon n="check" s={16} /></span>Matches this version of Talon, byte for byte.</p>}
      {!p.change && <p className="mt-1 text-silver">{open ? "This isn't a change that Talon expects, so it can't be approved here. Decline it unless you know what it is." : "Talon doesn't know what this is, and it was approved."}</p>}
      {!p.change && !open && <div className="mt-3"><Notice>It can happen from {moment(p.from)}. If nobody you trust explains it, move your money out of Talon before that.</Notice></div>}
      {!open && p.change && left > 0 && <p className="mt-2 text-sm text-silver">Approved. It can go live from {moment(p.from)}.</p>}
      {p.stopped.length > 0 && <p className="mt-2 text-sm text-silver">{p.stopped.length} of {council.needs} want it stopped.</p>}
      {open && yes && <p className="mt-2 text-sm text-silver">You approved it. Another wallet has to approve it too.</p>}
      <p className="mt-2 text-sm text-mute">Proposal {p.index}{p.change?.kind === "update" && <>, fingerprint <span className="font-mono">{fingerprint(p.change.program).slice(0, 8)}…{fingerprint(p.change.program).slice(-8)}</span></>}</p>
      {answer ? <div className="mt-4"><Sign wallet={wallet} label={says[answer].label} back={() => setAnswer(null)} act={(key) => act(answer, key)} /></div> : buttons.length > 0 && <div className={`mt-4 ${buttons.length > 1 ? "grid grid-cols-2 gap-2" : ""}`}>{buttons}</div>}
    </section>
  );
}
