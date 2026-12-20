"use client";
import Link from "next/link";
import { Icon } from "@/components/ui";

/** A titled group of rows, the way wallet settings are laid out. */
export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      {title && <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-mute">{title}</h2>}
      <ul className="divide-y divide-line overflow-hidden rounded-[24px] bg-panel">{children}</ul>
    </section>
  );
}
/** One setting: where it goes, and its current value. */
export function Row({ icon, label, value, href, warn }: { icon: string; label: string; value?: React.ReactNode; href: string; warn?: boolean }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3.5 active:bg-raised">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-raised text-bone"><Icon n={icon} s={18} /></span>
        <span className="min-w-0 flex-1 text-[15px]">{label}</span>
        {value !== undefined && <span className={`truncate text-sm ${warn ? "text-warn" : "text-mute"}`}>{value}</span>}
        <span className="text-mute"><Icon n="chevron" s={16} /></span>
      </Link>
    </li>
  );
}
