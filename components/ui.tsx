"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NETWORK, explorer, short, type Tx } from "@/lib/wallet";

const P: Record<string, string> = {
  send: "M7 17L17 7M9 7h8v8", receive: "M17 7L7 17M15 17H7V9", back: "M15 5l-7 7 7 7", check: "M5 12.5l4.5 4.5L19 7",
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", activity: "M3 12h4l3-8 4 16 3-8h4", key: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", clock: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z", copy: "M9 9h10v10H9zM5 15V5h10",
};
export function Icon({ n, s = 20 }: { n: keyof typeof P | string; s?: number }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[n]} /></svg>;
}
// Deterministic 7x7 mirrored dot grid from an address: lets people recognise a key at a glance.
export function Fingerprint({ address, size = 56 }: { address: string; size?: number }) {
  let h = 2166136261; for (const c of address) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const cells: React.JSX.Element[] = []; let s = h;
  for (let y = 0; y < 7; y++) for (let x = 0; x < 4; x++) {
    s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0; const on = ((s >>> 7) & 3) > 1;
    for (const cx of x === 3 ? [3] : [x, 6 - x]) cells.push(<circle key={`${y}-${cx}`} cx={cx * 10 + 5} cy={y * 10 + 5} r={on ? 3.6 : 1} fill={on ? "#8fe3ff" : "#3a4048"} />);
  }
  return <svg width={size} height={size} viewBox="0 0 70 70" role="img" aria-label="Key fingerprint">{cells}</svg>;
}
export function AddressBlock({ address }: { address: string }) {
  return <div className="grid grid-cols-4 gap-x-3 gap-y-1 font-mono text-[15px]">{(address.match(/.{1,4}/g) ?? []).map((c, i) => <span key={i}>{c}</span>)}</div>;
}
export const chunks = (a: string) => a.match(/.{1,4}/g)!.join(" ");
export function NetworkTag() {
  return <span className="flex items-center gap-1.5 text-xs text-warn"><span className="h-1.5 w-1.5 rounded-full bg-warn" />{NETWORK} · unaudited</span>;
}
export function Header({ title, back }: { title: string; back?: boolean }) {
  return (
    <header className="flex items-center gap-2 px-5 pb-6 pt-5">
      {back && <Link href="/" aria-label="Back" className="-ml-2 grid h-10 w-10 place-items-center text-mute"><Icon n="back" /></Link>}
      <h1 className="font-display text-xl font-semibold">{title}</h1>
      <div className="ml-auto"><NetworkTag /></div>
    </header>
  );
}
export function Btn({ children, onClick, href, kind = "primary", disabled }: { children: React.ReactNode; onClick?: () => void; href?: string; kind?: "primary" | "ghost"; disabled?: boolean }) {
  const c = `flex w-full items-center justify-center gap-2 rounded-[14px] py-3.5 text-[15px] font-medium transition disabled:opacity-35 ${kind === "primary" ? "bg-bone text-ink active:bg-bone/80" : "border border-line text-bone active:bg-panel"}`;
  return href ? <Link href={href} className={c}>{children}</Link> : <button onClick={onClick} disabled={disabled} className={c}>{children}</button>;
}
export function Field({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="block text-sm text-mute">{label}<input {...p} className="mt-2 w-full rounded-[14px] border border-line bg-panel px-4 py-3.5 text-[15px] text-bone outline-none focus:border-ice" /></label>;
}
export function Notice({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <div role="alert" className="flex items-center gap-3 border-y border-warn/40 py-3 text-sm text-warn"><span className="flex-1">{children}</span>{action}</div>;
}
export const ago = (time: number | null) => {
  if (!time) return "Just now";
  const m = Math.floor((Date.now() / 1000 - time) / 60);
  return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 2880 ? "Yesterday" : new Date(time * 1000).toLocaleDateString();
};
export function TxRow({ t }: { t: Tx }) {
  const sent = t.kind === "sent";
  return (
    <a href={explorer("tx", t.id)} target="_blank" rel="noreferrer" className="flex items-center gap-3 py-3.5">
      <div className={`grid h-10 w-10 place-items-center rounded-full border ${sent ? "border-line text-mute" : "border-ice/40 text-ice"}`}><Icon n={sent ? "send" : "receive"} s={18} /></div>
      <div className="min-w-0 flex-1">
        <p className="text-[15px]">{sent ? "Sent" : "Received"} <span className="font-mono text-sm text-mute">{short(t.peer)}</span></p>
        <p className="text-xs text-mute">{ago(t.time)}{t.status === "pending" && <span className="ml-2 text-warn">Confirming</span>}</p>
      </div>
      <p className={`text-[15px] tabular-nums ${sent ? "" : "text-ice"}`}>{sent ? "−" : "+"}{t.amount} <span className="text-mute">{t.token}</span></p>
    </a>
  );
}
const items = [{ href: "/", label: "Wallet", icon: "home" }, { href: "/activity", label: "Activity", icon: "activity" }, { href: "/create", label: "Security", icon: "key" }];
export function Nav() {
  const p = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-ink/95 backdrop-blur">
      <ul className="mx-auto flex max-w-[430px] pb-3">
        {items.map((i) => { const on = i.href === "/" ? p === "/" : p.startsWith(i.href); return (
          <li key={i.href} className="flex-1"><Link href={i.href} aria-current={on ? "page" : undefined} className={`flex flex-col items-center gap-1 pb-1 pt-3 text-xs ${on ? "text-bone" : "text-mute"}`}><Icon n={i.icon} />{i.label}</Link></li>
        ); })}
      </ul>
    </nav>
  );
}
