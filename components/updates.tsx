"use client";
import { useState } from "react";
import { Link } from "@/components/link";
import { Icon } from "@/components/ui";
import { PROGRAMS } from "@/lib/programs";
import { controlled, ready, useUpdates } from "@/lib/updates";

/** On the home screen of the wallet that controls Talon's programs, when a new version waits. Settings finds out which wallet that is; nobody else is asked about. */
export function UpdateNotice({ address }: { address: string }) {
  const [ask] = useState(() => controlled(address)), { value } = useUpdates(address, ask), [first, ...more] = value ? ready(value) : [];
  if (!first) return null;
  return <Link href="/settings/programs" className="mt-3 flex items-center gap-3 rounded-2xl bg-panel px-4 py-3 text-sm active:bg-raised"><Icon n="cube" s={18} /><span className="min-w-0 flex-1">{more.length ? `${more.length + 1} new program versions wait` : `A new version of the ${PROGRAMS[first.program].title.toLowerCase()} program waits`} for your approval.</span><Icon n="chevron" s={14} /></Link>;
}
