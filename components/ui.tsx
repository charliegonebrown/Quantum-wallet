"use client";
/** The pieces every screen is made of. */
import { Link } from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useBack } from "@/lib/back";
import { LOGOS } from "@/lib/logos";
import { useStored } from "@/lib/wallet";

const ICONS: Record<string, string> = {
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
  wallet: "M4 7.5A2.5 2.5 0 016.5 5H17v3M4 7.500V17a2 2 0 002 2h12a2 2 0 002-2v-7a2 2 0 00-2-2H4.500M16 13.500h.01",
  compass: "M12 3a9 9 0 100 18 9 9 0 000-18zM15.500 8.500l-2 5-5 2 2-5z",
  activity: "M4 7h11M12 4l3 3-3 3M20 17H9M12 14l-3 3 3 3",
  send: "M7 17L17 7M8.500 7H17v8.500", receive: "M17 7L7 17M15.500 17H7V8.500",
  back: "M15 5l-7 7 7 7", chevron: "M9 5l7 7-7 7", down: "M5 9l7 7 7-7", close: "M6 6l12 12M18 6L6 18", check: "M5 12.500l4.500 4.500L19 7", plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4",
  scan: "M4 8V6a2 2 0 012-2h2M16 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M8 20H6a2 2 0 01-2-2v-2M7 12h10",
  copy: "M10 9h8a1 1 0 011 1v9a1 1 0 01-1 1h-8a1 1 0 01-1-1v-9a1 1 0 011-1zM5 15V5a1 1 0 011-1h9", share: "M12 15V4M8 7.500L12 3.500l4 4M6 12v7a1 1 0 001 1h10a1 1 0 001-1v-7",
  eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 15a3 3 0 100-6 3 3 0 000 6z", eyeOff: "M4 4l16 16M10 5.700A9 9 0 0112 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 01-2.800 3.600M6.500 7.300A17 17 0 002.500 12s3.500 6.500 9.500 6.500a9 9 0 004.300-1.100M9.900 9.900a3 3 0 004.200 4.200",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3M12 14.500v2", key: "M15.500 3.500a5 5 0 11-3.700 8.400L4 19.700V21h3v-2h2v-2h2l1.600-1.600M16.500 7.500h.01", finger: "M7 18c1-2 1.500-4 1.500-6.500a3.500 3.500 0 017 0c0 3-.500 5.500-1.500 8M12 11.500c0 3.500-.700 6.500-2.200 9M5 14.500c.300-1 .500-2 .500-3a6.500 6.500 0 0113 0c0 1.800-.100 3.400-.400 5",
  shield: "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z", vault: "M4 5h16v13H4zM6 18v2M18 18v2M12 8.500a3 3 0 100 6 3 3 0 000-6zM12 8.500v-1M12 15.500v-1M16.500 11.500h.01",
  stake: "M12 3l8 4-8 4-8-4zM4 12l8 4 8-4M4 17l8 4 8-4", cube: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9", coins: "M12 4a8 8 0 100 16 8 8 0 000-16zM12 8a4 4 0 100 8 4 4 0 000-8z", image: "M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM4 16l5-5 4 4 2-2 5 5M15.500 9h.01",
  person: "M12 12a4 4 0 100-8 4 4 0 000 8zM4.500 20c.600-3.600 3.600-5.500 7.500-5.500s6.900 1.900 7.500 5.500", link: "M10 14a4 4 0 005.660 0l3-3a4 4 0 00-5.660-5.660l-1 1M14 10a4 4 0 00-5.660 0l-3 3a4 4 0 005.660 5.660l1-1",
  pen: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", clock: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z", info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5.500M12 7.500v.01", alert: "M12 4l9 16H3zM12 10v4.500M12 17v.01",
  phone: "M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2", download: "M12 4v11M7 10.500l5 5 5-5M5 20h14", mail: "M4 6h16v12H4zM4 7l8 6 8-6", drop: "M12 3c3 4 6 7.500 6 11a6 6 0 01-12 0c0-3.500 3-7 6-11z", globe: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.500 2.500 3.500 5.500 3.500 9s-1 6.500-3.500 9c-2.500-2.500-3.500-5.500-3.500-9s1-6.500 3.500-9z", out: "M9 6H6a1 1 0 00-1 1v11a1 1 0 001 1h11a1 1 0 001-1v-3M13 5h6v6M19 5l-8 8",
};
export function Icon({ n, s = 20 }: { n: string; s?: number }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0"><path d={ICONS[n]} /></svg>;
}

/** A 7 by 7 mirrored pattern of dots made from an address: lets people recognise one at a glance. */
export function Fingerprint({ address, size = 56, className = "text-silver" }: { address: string; size?: number; className?: string }) {
  let h = 2166136261; for (const c of address) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const cells: React.JSX.Element[] = []; let s = h;
  for (let y = 0; y < 7; y++) for (let x = 0; x < 4; x++) {
    s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0; const on = ((s >>> 7) & 3) > 1;
    for (const cx of x === 3 ? [3] : [x, 6 - x]) cells.push(<circle key={`${y}-${cx}`} cx={cx * 10 + 5} cy={y * 10 + 5} r={on ? 3.8 : 1} fill="currentColor" opacity={on ? 1 : 0.35} />);
  }
  return <svg width={size} height={size} viewBox="0 0 70 70" aria-hidden className={`shrink-0 ${className}`}>{cells}</svg>;
}
/** A wallet's or a contact's face: its pattern, in a circle. */
export function Avatar({ address, size = 44, className = "bg-raised" }: { address: string; size?: number; className?: string }) {
  return <span style={{ width: size, height: size }} className={`grid shrink-0 place-items-center rounded-full ${className}`}><Fingerprint address={address} size={Math.round(size * 0.58)} className="text-bone" /></span>;
}
/** A token as a coin: its own logo if Talon knows it, else the pattern of its address, so no two look alike. */
export function Coin({ mint, size = 44 }: { mint: string; size?: number }) {
  const logo = LOGOS[mint];
  if (!logo) return <Avatar address={mint} size={size} />;
  // USDC's is a whole coin. Solana's is a mark, with room around it on a dark one.
  const wide = mint === "SOL" ? Math.round(size * 0.54) : size;
  return <span style={{ width: size, height: size }} className="grid shrink-0 place-items-center overflow-hidden rounded-full bg-black"><img src={logo} alt="" style={{ width: wide }} /></span>;
}
/** A whole address, in fours, with the two ends people compare brighter than the rest. */
export function AddressBlock({ address }: { address: string }) {
  const groups = [address.slice(0, 4), ...(address.slice(4, -4).match(/.{1,4}/g) ?? []), address.slice(-4)];
  return <p className="select-all font-mono text-[15px] leading-7">{groups.map((g, i) => <span key={i} className={`mr-[0.55em] inline-block ${i === 0 || i === groups.length - 1 ? "font-semibold text-bone" : "text-mute"}`}>{g}</span>)}</p>;
}

/** Round, with one icon. */
export function IconBtn({ icon, label, href, onClick, plain }: { icon: string; label: string; href?: string; onClick?: () => void; plain?: boolean }) {
  const c = `grid h-11 w-11 shrink-0 place-items-center rounded-full text-bone ${plain ? "active:bg-panel" : "bg-panel active:bg-raised"}`;
  return href ? <Link href={href} aria-label={label} className={c}><Icon n={icon} /></Link> : <button type="button" onClick={onClick} aria-label={label} className={c}><Icon n={icon} /></button>;
}
/**
 * One screen: a title with a way back, what it shows, and its main buttons,
 * which stay in reach at the bottom. `back` is where to go for someone who
 * opened this screen directly, or what to do instead. None for the main tabs.
 */
export function Screen({ title, back, side, foot, children }: { title: string; back?: string | (() => void); side?: React.ReactNode; foot?: React.ReactNode; children: React.ReactNode }) {
  const leave = useBack(typeof back === "string" ? back : "/");
  return (
    <main className="flex flex-1 flex-col">
      {back ? (
        <header className="safe-top flex items-center gap-2 px-4 pb-4">
          <IconBtn icon="back" label="Back" onClick={typeof back === "function" ? back : leave} plain />
          <h1 className="min-w-0 flex-1 truncate text-center font-display text-lg font-semibold">{title}</h1>
          <span className="grid min-w-11 place-items-center">{side}</span>
        </header>
      ) : (
        <header className="safe-top flex items-center justify-between px-5 pb-5"><h1 className="mt-2 font-display text-[28px] font-semibold leading-tight">{title}</h1>{side}</header>
      )}
      <div className="flex-1 px-5 pb-6">{children}</div>
      {foot && <div className="foot safe-bottom sticky bottom-0 z-10 space-y-2 bg-ink px-5 pt-2">{foot}</div>}
    </main>
  );
}

/** `submit` sends the form it is in, as Enter on the keyboard then does too. `file` is for a link to a download, not to a screen. */
export function Btn({ children, onClick, href, kind = "primary", disabled, replace, submit, file }: { children: React.ReactNode; onClick?: () => void; href?: string; kind?: "primary" | "ghost" | "danger"; disabled?: boolean; replace?: boolean; submit?: boolean; file?: boolean }) {
  const look = { primary: "bg-bone text-ink active:bg-silver", ghost: "bg-bone/[.09] text-bone active:bg-bone/[.16]", danger: "bg-warn text-ink active:opacity-80" }[kind];
  const c = `flex min-h-14 w-full items-center justify-center gap-2 rounded-full px-5 text-base font-semibold disabled:opacity-35 ${look}`;
  if (file) return <a href={href} onClick={onClick} className={c}>{children}</a>;
  return href && !disabled ? <Link href={href} replace={replace} className={c}>{children}</Link> : <button type={submit ? "submit" : "button"} onClick={onClick} disabled={disabled} className={c}>{children}</button>;
}
/** A small one, inside a row or a card. */
export function Chip({ children, onClick, href, label, on }: { children: React.ReactNode; onClick?: () => void; href?: string; label?: string; on?: boolean }) {
  const c = `inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-semibold ${on ? "bg-bone text-ink" : "bg-raised text-bone"}`;
  return href ? <Link href={href} aria-label={label} className={c}>{children}</Link> : <button type="button" onClick={onClick} aria-label={label} className={c}>{children}</button>;
}
/** 16px text, so a phone doesn't zoom in on it. A password can be shown while it's typed. */
export function Field({ label, side, type, ...p }: { label: string; side?: React.ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId(), box = useRef<HTMLInputElement>(null); const [shown, setShown] = useState(false); const secret = type === "password";
  // React writes what is typed into the page's markup as well, where a password has no business.
  useEffect(() => { if (secret) box.current?.removeAttribute("value"); });
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm text-mute">{label}</label>
      <div className="flex items-center rounded-2xl border border-raised bg-ink pr-1.5 focus-within:border-silver">
        <input {...(secret && { autoCapitalize: "none", autoCorrect: "off", spellCheck: false })} {...p} ref={box} id={id} type={secret && shown ? "text" : type} className="h-14 min-w-0 flex-1 bg-transparent pl-4 pr-2 text-base text-bone outline-none" />
        {secret && <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide what you typed" : "Show what you typed"} className="grid h-11 w-11 shrink-0 place-items-center text-mute"><Icon n={shown ? "eyeOff" : "eye"} /></button>}
        {side}
      </div>
    </div>
  );
}
/** A strong password for someone who would rather not think of one. They type it once more themselves, so it is written down. */
export function Suggest({ use }: { use: (words: string) => void }) {
  const [words, setWords] = useState("");
  const make = async () => { const made = (await import("@/lib/words")).sixWords(); setWords(made); use(made); };
  if (!words) return <button type="button" onClick={make} className="-mt-3 min-h-11 text-sm font-semibold text-silver">Make a strong one for me</button>;
  return (
    <div className="rounded-2xl bg-panel p-4">
      <p aria-label="Your new password" className="select-all font-display text-xl font-medium leading-snug">{words}</p>
      <p className="mt-2 text-sm text-mute">Write these six words down, in this order. Then type them below.</p>
      <button type="button" onClick={make} className="mt-1 min-h-11 text-sm font-semibold text-silver">Make another</button>
    </div>
  );
}
/** Something to act on. `quiet` for what is only good to know. */
export function Notice({ children, action, quiet }: { children: React.ReactNode; action?: React.ReactNode; quiet?: boolean }) {
  return <div role={quiet ? undefined : "alert"} className={`flex items-center gap-3 rounded-2xl px-4 py-3 text-sm ${quiet ? "bg-panel text-silver" : "bg-warn/10 text-warn"}`}><Icon n={quiet ? "info" : "alert"} s={18} /><span className="min-w-0 flex-1">{children}</span>{action}</div>;
}
/** What went wrong, under the field or button it is about. */
export const Fault = ({ children }: { children?: React.ReactNode }) => (children ? <p role="alert" className="mt-3 text-sm text-warn">{children}</p> : null);

/** Where rows will be, while Solana answers. */
export function Loading({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="flex items-center gap-3 py-3"><span className="dots h-11 w-11 rounded-full" /><span className="flex-1 space-y-2"><span className="dots block h-3 w-28" /><span className="dots block h-3 w-20" /></span><span className="dots h-3 w-16" /></div>)}
    </div>
  );
}

/** A panel that rises over the screen. Tap outside it, or go back, to close. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // The browser would pick the close button. A field is what someone came to fill in; without one, the panel itself.
  useEffect(() => { const d = ref.current; if (d && !d.open) { d.showModal(); (d.querySelector("input") ?? d).focus(); } }, []);
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current) close(); }} className="sheet">
      <div className="safe-bottom px-5 pt-3">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-display text-lg font-semibold">{title}</h2><IconBtn icon="close" label="Close" onClick={close} plain /></div>
        {children}
      </div>
    </dialog>
  );
}

/** A wait in words. */
export const span = (seconds: number) => {
  if (seconds >= 86_400 && seconds % 86_400 === 0) return seconds === 86_400 ? "1 day" : `${seconds / 86_400} days`;
  if (seconds < 60) return `${Math.max(0, Math.ceil(seconds))} s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 360) / 10} h`;
  return `${Math.round(seconds / 8640) / 10} days`;
};
/** The time now, in seconds, for what is waiting. */
export const useNow = () => { const [now, setNow] = useState(() => Date.now() / 1000); useEffect(() => { const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []); return now; };
export const moment = (time: number) => new Date(time * 1000).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const ago = (time: number | null) => {
  if (!time) return "Just now";
  const m = Math.floor((Date.now() / 1000 - time) / 60);
  return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : m < 2880 ? "Yesterday" : new Date(time * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

const TABS = [["/", "Wallet", "wallet"], ["/explore", "Explore", "compass"], ["/activity", "Activity", "activity"], ["/settings", "Settings", "gear"]] as const;
/** The four main screens. Only there: everywhere else the bottom belongs to that screen's own buttons. */
export function Tabs() {
  const path = usePathname(), wallet = useStored();
  if (!wallet || !TABS.some(([href]) => href === path)) return null;
  return (<>
    <div aria-hidden className="h-24" />
    <nav aria-label="Main" className="safe-bottom fixed inset-x-0 bottom-0 z-10 border-t border-panel bg-ink pt-2">
      <ul className="mx-auto flex max-w-[430px] px-2">{TABS.map(([href, label, icon]) => (
        <li key={href} className="flex-1"><Link href={href} aria-current={href === path ? "page" : undefined} className={`flex flex-col items-center gap-1 py-1.5 text-xs font-medium ${href === path ? "text-bone" : "text-mute"}`}><Icon n={icon} s={23} />{label}</Link></li>
      ))}</ul>
    </nav>
  </>);
}

/** A row of choices, one of them on. */
export function Pills<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label?: string }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">{options.map((o) => <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)} className={`min-h-9 rounded-full px-4 text-sm font-semibold ${o === value ? "bg-bone text-ink" : "bg-panel text-silver"}`}>{o}</button>)}</div>;
}
