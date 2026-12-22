"use client";
import { Link } from "@/components/link";
import { Icon } from "@/components/ui";

/** Rows that belong together, under a title if they need one. */
export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className={title ? "mt-7" : "mt-3"}>
      {title && <h2 className="mb-2 px-1 text-sm text-mute">{title}</h2>}
      <ul className="divide-y divide-line/60 overflow-hidden rounded-[24px] bg-panel">{children}</ul>
    </section>
  );
}
/** One row: where it goes or what it does, and its value now. */
export function Row({ icon, label, value, href, onClick, warn, note }: { icon: string; label: string; value?: React.ReactNode; href?: string; onClick?: () => void; warn?: boolean; note?: string }) {
  const away = !!href && /^(https?:|mailto:)/.test(href), c = "flex w-full items-center gap-3.5 px-4 py-4 text-left active:bg-raised";
  const body = (<>
    <Icon n={icon} s={21} />
    <span className="min-w-0 flex-1"><span className="block">{label}</span>{note && <span className="block text-sm text-mute">{note}</span>}</span>
    {value !== undefined && <span className={`max-w-[45%] truncate text-sm ${warn ? "text-warn" : "text-mute"}`}>{value}</span>}
    {href && <span className="text-mute"><Icon n={away ? "out" : "chevron"} s={16} /></span>}
  </>);
  return <li>{!href ? <button type="button" onClick={onClick} className={c}>{body}</button> : away ? <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={c}>{body}</a> : <Link href={href} className={c}>{body}</Link>}</li>;
}
