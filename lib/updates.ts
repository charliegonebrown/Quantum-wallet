"use client";
/** Changes to Talon's programs: what waits for a wallet that decides about them, and what is on its way for everyone. */
import { useCallback } from "react";
import { recall } from "./cache";
import { controllersOfPrograms, councilNow, ifThere, uploadsFor, type Proposal, type Upload } from "./chain";
import { CARRY_OUT, VOTE, type Council } from "./council";
import { NETWORK } from "./network";
import { PROGRAMS, PROGRAM_NAMES, type ProgramName } from "./programs";
import { useLive } from "./wallet";

export type Updates = {
  /** The programs that the wallet controls by itself, and what was uploaded for it. For almost everyone, nothing. */
  mine: ProgramName[];
  uploads: Upload[];
  /** The wallets that decide together, if there are any, the programs that they control, and what they still have to do. */
  council: (Council & { has: ProgramName[] }) | null;
  proposals: Proposal[];
  /** How many open proposals weren't looked at. */
  more: number;
};
const key = (address: string) => `updates/3/${address}`;
const mayOf = ({ council }: Updates, address: string) => council?.members.find((m) => m.address === address)?.may ?? 0;
export const hasSay = (updates: Updates | undefined, address: string) => !!updates && (updates.mine.length > 0 || mayOf(updates, address) > 0);
/** Whether it had one when this wallet was last asked about. */
export const hadSay = (address: string) => hasSay(recall<Updates>(key(address))?.value, address);

/** `ask` false: says nothing, and asks nobody. `number`: a proposal to look at, whatever else there is. */
export function useUpdates(address: string, ask = true, number?: number) {
  const load = useCallback(async (): Promise<Updates> => {
    const controllers = await controllersOfPrograms(), of = (who: string) => PROGRAM_NAMES.filter((name) => controllers[name] === who), mine = of(address);
    const [uploads, now] = await Promise.all([mine.length ? uploadsFor(address) : [], NETWORK.council ? ifThere(councilNow(NETWORK.council, number)) : null]);
    return { mine, uploads, council: now && { ...now.council, has: of(now.council.seat) }, proposals: now?.proposals ?? [], more: now?.more ?? 0 };
  }, [address, number]);
  return useLive<Updates>(ask ? load : null, 120, key(address));
}

/**
 * For everyone, now and then. `from`: when something can happen that was approved, and that Talon doesn't know. That is what the
 * wait is for. `blind`: nobody could tell for a day.
 */
export function useAlarm(): { from?: number; blind: boolean } {
  const load = useCallback(async () => {
    const unknown = (await councilNow(NETWORK.council!, "approved")).proposals.filter((p) => !p.change).map((p) => p.from);
    // A page that was open since before an update doesn't know that one either. The newest version of Talon does.
    if (unknown.length && performance.now() > 600_000) { location.reload(); return []; }
    return unknown;
  }, []);
  const { value, error } = useLive<number[]>(NETWORK.council ? load : null, 900, "alarm"), last = recall("alarm")?.at;
  return { from: value?.length ? Math.min(...value) : undefined, blind: !!error && !!last && Date.now() - last > 86_400_000 };
}

/** The uploads this wallet can put live by itself: versions that Talon expects, of programs that it controls. */
export const ready = ({ mine, uploads }: Updates) => uploads.filter((u) => u.program && mine.includes(u.program)) as (Upload & { program: ProgramName })[];
/** What this wallet can do about a proposal at `now`, in seconds. */
export function canDo(updates: Updates, p: Proposal, address: string, now: number) {
  const may = mayOf(updates, address), votes = (may & VOTE) > 0;
  return {
    /** One that Talon doesn't know can only be declined. */
    approve: votes && p.state === "open" && !!p.change && !p.approved.includes(address),
    decline: votes && p.state === "open" && !p.declined.includes(address),
    stop: votes && p.state === "approved" && !p.stopped.includes(address),
    /** Whoever has the programs hands them over by doing this. Solana's clock can be a little behind. */
    carryOut: (may & CARRY_OUT) > 0 && p.state === "approved" && !!p.change && p.from + 5 <= now && (p.change.kind !== "take" || p.change.from === address),
  };
}
/** What waits for this wallet to say yes, in a sentence each. */
export function waitingFor(updates: Updates, address: string, now = Date.now() / 1000): string[] {
  const title = (name: ProgramName) => PROGRAMS[name].title.toLowerCase();
  return [
    ...ready(updates).map((u) => `A new version of the ${title(u.program)} program waits for your approval.`),
    ...updates.proposals.flatMap((p) => {
      const can = canDo(updates, p, address, now), what = p.change?.kind === "update" ? `A new version of the ${title(p.change.program)} program` : "A change in who decides about Talon's programs";
      return can.approve ? [`${what} waits for your approval.`] : can.carryOut ? [`${what} is approved, and can go live.`] : [];
    }),
  ];
}

/**
 * The proposals in the order that they are shown in, and how many aren't. First the one that somebody was sent a link to, then
 * what is approved, then what Talon knows, and last what it doesn't. Of the same thing asked several times, the one that has the
 * most votes, or else the first. So nobody can bury one under others.
 */
export function arrange({ proposals, more }: Updates, number?: number): { shown: Proposal[]; hidden: number } {
  const kinds = ["update", "replace", "take", "discard"], rank = (p: Proposal) => (p.index === number ? 0 : p.state === "approved" ? 1 : p.change ? 2 + kinds.indexOf(p.change.kind) : 9);
  const best = new Map<string, Proposal>();
  for (const p of proposals) {
    const what = p.state === "approved" || !p.change || p.index === number ? `${p.index}` : p.change.kind === "update" ? p.change.program : JSON.stringify(p.change), other = best.get(what);
    if (!other || p.approved.length > other.approved.length || (p.approved.length === other.approved.length && p.index < other.index)) best.set(what, p);
  }
  const all = [...best.values()].sort((a, b) => rank(a) - rank(b) || a.from - b.from || a.index - b.index), sure = all.filter((p) => rank(p) < 2), rest = all.filter((p) => rank(p) >= 2);
  // Enough of each kind, so that none of them fills the page.
  const few = rest.filter((p, _, list) => list.filter((q) => rank(q) === rank(p)).indexOf(p) < 3);
  return { shown: [...sure, ...few], hidden: proposals.length - sure.length - few.length + more };
}
