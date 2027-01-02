"use client";
import { useState } from "react";
import { Link } from "@/components/link";
import { Icon, moment } from "@/components/ui";
import { hadSay, useAlarm, useUpdates, waitingFor } from "@/lib/updates";

/**
 * On the home screen, about Talon's programs. For a wallet that decides about them, when something waits for it: Settings
 * finds out which wallets do, and no other is asked about. And for everyone, if a change was approved that Talon doesn't know.
 */
export function UpdateNotice({ address }: { address: string }) {
  const [ask] = useState(() => hadSay(address)), { value } = useUpdates(address, ask), { from, blind } = useAlarm(), alarm = from !== undefined || blind, [first, ...more] = value ? waitingFor(value, address) : [];
  const says = from !== undefined ? `A change to Talon's programs was approved that Talon doesn't know. It can happen from ${moment(from)}.` : blind ? "Talon couldn't see for a day whether its programs are about to change." : more.length ? `${more.length + 1} changes to Talon's programs wait for you.` : first;
  if (!says) return null;
  return <Link href="/settings/programs" className={`mt-3 flex items-center gap-3 rounded-2xl bg-panel px-4 py-3 text-sm active:bg-raised ${alarm ? "text-warn" : ""}`}><Icon n={alarm ? "alert" : "cube"} s={18} /><span className="min-w-0 flex-1">{says}</span><Icon n="chevron" s={14} /></Link>;
}
