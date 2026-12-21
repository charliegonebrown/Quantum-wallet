"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { explorer, short, type Tx } from "@/lib/wallet";

const P: Record<string, string> = {
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
  chevron: "M9 5l7 7-7 7", compass: "M12 3a9 9 0 100 18 9 9 0 000-18zM15.5 8.5l-2 5-5 2 2-5z", search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4", mail: "M4 6h16v12H4zM4 7l8 6 8-6", drop: "M12 3c3 4 6 7.5 6 11a6 6 0 01-12 0c0-3.5 3-7 6-11z", globe: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14", info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5v.5", link: "M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1",
  pen: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", coins: "M12 4a8 8 0 100 16 8 8 0 000-16zM14.5 9.5h-3.5a1.5 1.5 0 000 3h2a1.5 1.5 0 010 3H9.5M12 8v1.5M12 15.5V17", phone: "M8 3h8v18H8zM11 18h2", shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", wallets: "M4 7h16v12H4zM4 7l2-3h12l2 3M16 13h2",
  send: "M7 17L17 7M9 7h8v8", receive: "M17 7L7 17M15 17H7V9", back: "M15 5l-7 7 7 7", check: "M5 12.5l4.5 4.5L19 7",
  scan: "M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M8 8h3v3H8zM13 13h3v3h-3zM13 8h3v3h-3zM8 13h3v3H8z", person: "M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20c.6-3.6 3.6-5.5 7.5-5.5s6.9 1.9 7.5 5.5", finger: "M7 18c1-2 1.5-4 1.5-6.500a3.5 3.5 0 017 0c0 3-.5 5.5-1.5 8M12 11.500c0 3.5-.7 6.5-2.2 9M5 14.500c.3-1 .5-2 .5-3a6.5 6.5 0 0113 0c0 1.8-.1 3.4-.4 5", image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9.5a1 1 0 100-.1", lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3M12 14.5v2", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", activity: "M3 12h4l3-8 4 16 3-8h4", key: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", clock: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z", copy: "M9 9h10v10H9zM5 15V5h10",
};
export function Icon({ n, s = 20 }: { n: keyof typeof P | string; s?: number }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[n]} /></svg>;
}
/** The app's own mark: a falcon, for the Falcon-512 key. Takes the text colour. */
export function Mark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" fill="currentColor" fillRule="evenodd" aria-hidden><path d="M29.5 26L21 15L4 8L7 20L15 25.5L8.5 26L13 35.5L21 36L16.5 40.5L23 47L29 40.5ZM35 40.5L41 47L47.5 40.5L43 36L51 35.5L55.5 26L49 25.5L57 20L60 8L43 15L34.5 26Z" /><path d="M32 8L37.8 12.5L38.6 19L35 24.5L36.2 38L39.5 50L32 58L24.5 50L27.8 38L29 24.5L25.4 19L26.2 12.5ZM27.4 14.2L31 16.8L28.4 17.8ZM35.6 17.8L33 16.8L36.6 14.2ZM32 18.6L33.9 20.8L32 25.5L30.1 20.8Z" /></svg>;
}
// Deterministic 7x7 mirrored dot grid from an address: lets people recognise a key at a glance.
export function Fingerprint({ address, size = 56, className = "text-silver" }: { address: string; size?: number; className?: string }) {
  let h = 2166136261; for (const c of address) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const cells: React.JSX.Element[] = []; let s = h;
  for (let y = 0; y < 7; y++) for (let x = 0; x < 4; x++) {
    s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0; const on = ((s >>> 7) & 3) > 1;
    for (const cx of x === 3 ? [3] : [x, 6 - x]) cells.push(<circle key={`${y}-${cx}`} cx={cx * 10 + 5} cy={y * 10 + 5} r={on ? 3.8 : 1} fill="currentColor" opacity={on ? 1 : 0.35} />);
  }
  return <svg width={size} height={size} viewBox="0 0 70 70" role="img" aria-label="Key fingerprint" className={`shrink-0 ${className}`}>{cells}</svg>;
}
export function AddressBlock({ address }: { address: string }) {
  return <div className="grid grid-cols-4 gap-x-3 gap-y-1 font-mono text-[15px]">{(address.match(/.{1,4}/g) ?? []).map((c, i) => <span key={i}>{c}</span>)}</div>;
}
export const chunks = (a: string) => a.match(/.{1,4}/g)!.join(" ");
export function Header({ title, back }: { title: string; back?: boolean | string }) {
  return (
    <header className="flex items-center gap-2 px-5 pb-6 pt-5">
      {back && <Link href={typeof back === "string" ? back : "/"} aria-label="Back" className="-ml-1 mr-1 grid h-10 w-10 place-items-center rounded-full bg-panel text-bone"><Icon n="back" /></Link>}
      <h1 className="font-display text-xl font-semibold">{title}</h1>
    </header>
  );
}
export function Btn({ children, onClick, href, kind = "primary", disabled }: { children: React.ReactNode; onClick?: () => void; href?: string; kind?: "primary" | "ghost"; disabled?: boolean }) {
  const c = `flex w-full items-center justify-center gap-2 rounded-full py-4 text-[15px] font-semibold transition disabled:opacity-35 ${kind === "primary" ? "bg-bone text-ink active:bg-silver" : "bg-panel text-bone active:bg-raised"}`;
  return href ? <Link href={href} className={c}>{children}</Link> : <button onClick={onClick} disabled={disabled} className={c}>{children}</button>;
}
export function Field({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="block text-sm text-mute">{label}<input {...p} className="mt-2 w-full rounded-2xl border border-[#63636e]/60 bg-ink/40 px-4 py-4 text-[15px] text-bone outline-none focus:border-silver" /></label>;
}
export function Notice({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <div role="alert" className="flex items-center gap-3 rounded-2xl bg-warn/10 px-4 py-3 text-sm text-warn"><span className="flex-1">{children}</span>{action}</div>;
}
/** A wait in words. */
export const span = (seconds: number) => {
  if (seconds < 60) return `${Math.max(0, Math.ceil(seconds))} s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 360) / 10} h`;
  return `${Math.round(seconds / 8640) / 10} days`;
};
export const ago = (time: number | null) => {
  if (!time) return "Just now";
  const m = Math.floor((Date.now() / 1000 - time) / 60);
  return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 2880 ? "Yesterday" : new Date(time * 1000).toLocaleDateString();
};
export function TxRow({ t }: { t: Tx }) {
  const sent = t.kind === "sent";
  return (
    <a href={explorer("tx", t.id)} target="_blank" rel="noreferrer" className="flex items-center gap-3 py-3.5">
      <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${sent ? "bg-bone/[.08] text-bone" : "bg-raised text-bone"}`}><Icon n={sent ? "send" : "receive"} s={18} /></div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px]">{sent ? "Sent" : "Received"} <span className="font-mono text-sm text-mute">{short(t.peer)}</span></p>
        <p className="text-xs text-mute">{ago(t.time)}{t.status === "pending" && <span className="ml-2 text-warn">Confirming</span>}</p>
      </div>
      <p className={`whitespace-nowrap text-[15px] tabular-nums ${sent ? "" : "text-silver"}`}>{sent ? "−" : "+"}{Number(t.amount.toFixed(5))} <span className="text-mute">{t.token}</span></p>
    </a>
  );
}
const items = [{ href: "/", label: "Wallet", icon: "home" }, { href: "/explore", label: "Explore", icon: "compass" }, { href: "/activity", label: "Activity", icon: "activity" }, { href: "/settings", label: "Settings", icon: "gear" }];
export function Nav() {
  const p = usePathname();
  if (p === "/connect" || p === "/create" || p === "/about") return null; // A window for one question from another site; and setting up.
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-ink via-ink to-transparent pb-4 pt-6">
      <ul className="mx-auto flex w-[calc(100%-40px)] max-w-[390px] justify-between rounded-full bg-panel p-1.5">
        {items.map((i) => { const on = i.href === "/" ? p === "/" : p.startsWith(i.href); return (
          <li key={i.href} className={on ? "flex-[1.5]" : "flex-1"}><Link href={i.href} aria-label={i.label} aria-current={on ? "page" : undefined} className={`flex h-12 items-center justify-center gap-2 rounded-full text-sm font-semibold ${on ? "bg-bone text-ink" : "text-mute"}`}><Icon n={i.icon} />{on && i.label}</Link></li>
        ); })}
      </ul>
    </nav>
  );
}
/** A row of choices, one of them on. */
export function Pills<T extends string>({ options, value, onChange, dark }: { options: readonly T[]; value: T; onChange: (v: T) => void; dark?: boolean }) {
  return <div role="group" className="flex gap-1.5">{options.map((o) => <button key={o} aria-pressed={o === value} onClick={() => onChange(o)} className={`min-h-9 rounded-full px-3.5 text-[13px] font-semibold ${dark ? (o === value ? "bg-bone text-ink" : "bg-bone/10 text-bone") : o === value ? "bg-bone text-ink" : "bg-raised text-silver"}`}>{o}</button>)}</div>;
}
/** One slim line that says what to do next, and does it. */
export function Strip({ icon, children, action, href, onClick }: { icon: string; children: React.ReactNode; action?: string; href?: string; onClick?: () => void }) {
  const c = "bg-panel flex w-full items-center gap-2.5 rounded-full py-2 pl-4 pr-2 text-left text-[13px]";
  const body = <><span className="text-silver"><Icon n={icon} s={16} /></span><span className="min-w-0 flex-1 py-1">{children}</span>{action && <span className="bg-bone shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold text-ink">{action}</span>}</>;
  return href ? <Link href={href} className={c}>{body}</Link> : onClick ? <button onClick={onClick} className={c}>{body}</button> : <div role="status" className={c}>{body}</div>;
}
