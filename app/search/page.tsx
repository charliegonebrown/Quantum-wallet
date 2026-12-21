"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Fingerprint, Header, Icon } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { readMint } from "@/lib/chain";
import { useContacts } from "@/lib/contacts";
import { isSolName, resolveName } from "@/lib/names";
import { supportLink } from "@/lib/support";
import type { Stored } from "@/lib/vault";
import { setWatched, useWatched } from "@/lib/watched";
import { explorer, short, useTokens } from "@/lib/wallet";

/** Places in the app, found by the words people use for them. */
const PLACES: [string, string, string][] = [
  ["Back up your wallet", "/settings/backup", "backup file restore recovery password"],
  ["App lock and fingerprint", "/settings/security", "lock fingerprint passkey timer security"],
  ["How quantum-safe is this?", "/settings/quantum", "quantum falcon safe security"],
  ["Network", "/settings/network", "devnet mainnet network status"],
  ["Contacts", "/contacts", "contacts address book people"],
  ["Tokens", "/tokens", "tokens hide import close spam"],
  ["Connected apps", "/apps", "apps sites connect dapp"],
  ["Signed messages", "/message", "sign message verify proof"],
  ["Staking", "/stake", "stake earn validator yield"],
  ["Vault", "/vault", "vault limit recovery stolen"],
  ["Collectibles", "/nfts", "nft collectibles"],
  ["Install Talon", "/settings/install", "install home screen app"],
  ["Get test SOL", "/explore", "faucet airdrop test sol free"],
  ["Contact support", supportLink(), "help support email contact"],
];

export default function Page() { return <Gate>{(wallet) => <Search wallet={wallet} />}</Gate>; }
function Search({ wallet }: { wallet: Stored }) {
  const [q, setQ] = useState(""); const text = q.trim(), low = text.toLowerCase();
  const contacts = useContacts(), held = useTokens(wallet.address), watched = useWatched();
  const [mint, setMint] = useState<Awaited<ReturnType<typeof readMint>>>(null); const [named, setNamed] = useState<{ name: string; address?: string; error?: string } | null>(null);
  useEffect(() => { setMint(null); if (isAddress(text)) readMint(text).then(setMint, () => {}); }, [text]);
  useEffect(() => {
    setNamed(null); if (!isSolName(text)) return;
    const t = setTimeout(() => resolveName(low).then((address) => setNamed({ name: low, address }), (e) => setNamed({ name: low, error: (e as Error).message })), 350);
    return () => clearTimeout(t);
  }, [text, low]);
  const tokens = low ? (held.value ?? []).filter((t) => [t.symbol, t.name, t.mint].some((s) => s.toLowerCase().includes(low))) : [];
  const people = low ? contacts.filter((c) => c.name.toLowerCase().includes(low) || c.address.toLowerCase().includes(low)) : [];
  const places = low ? PLACES.filter(([title, , words]) => `${title} ${words}`.toLowerCase().includes(low)).slice(0, 5) : [];
  const row = "flex items-center gap-3 px-4 py-3.5 active:bg-raised";
  const group = (title: string, items: React.ReactNode[]) => items.length ? <section className="mt-6"><h2 className="mb-2 px-1 text-sm font-medium text-mute">{title}</h2><ul className="divide-y divide-line overflow-hidden rounded-[24px] bg-panel">{items}</ul></section> : null;
  const target = isAddress(text) ? text : named?.address;
  const nothing = low && !target && !named && !tokens.length && !people.length && !places.length;
  return (
    <main>
      <Header title="Search" back />
      <div className="px-5 pb-6">
        <label className="flex items-center gap-3 rounded-full bg-panel px-4"><span className="text-mute"><Icon n="search" s={18} /></span>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Tokens, contacts, settings, an address or name.sol" spellCheck={false} autoCapitalize="none" className="min-w-0 flex-1 bg-transparent py-3.5 text-[15px] text-bone outline-none placeholder:text-mute" /></label>
        {target && group(named ? named.name : "Address", [
          <li key="who" className="flex items-center gap-3 px-4 py-3.5"><Fingerprint address={target} size={36} /><span className="font-mono text-sm">{short(target)}</span></li>,
          ...(mint ? [] : [<li key="send"><Link href={`/send?to=${target}`} className={row}><Icon n="send" s={18} /><span className="flex-1">Send to this address</span></Link></li>]),
          ...(mint ? [<li key="watch"><button onClick={() => setWatched(mint.mint, !watched.includes(mint.mint))} className={`${row} w-full text-left`}><Icon n="coins" s={18} /><span className="flex-1">{watched.includes(mint.mint) ? `Watching ${mint.symbol}. Stop watching` : `Import ${mint.symbol} as a token`}</span></button></li>] : []),
          <li key="exp"><a href={explorer("address", target)} target="_blank" rel="noreferrer" className={row}><Icon n="globe" s={18} /><span className="flex-1">See it on Solana Explorer</span></a></li>,
        ])}
        {named?.error && <p role="alert" className="mt-4 px-1 text-sm text-warn">{named.error}</p>}
        {group("Tokens", tokens.map((t) => <li key={t.mint}><Link href={`/send?asset=${t.mint}`} className={row}><span className="grid h-9 w-9 place-items-center rounded-full bg-raised text-[10px] font-semibold">{t.known ? t.symbol : "?"}</span><span className="flex-1">{t.known ? t.name : t.symbol}</span></Link></li>))}
        {group("Contacts", people.map((c) => <li key={c.address}><Link href={`/send?to=${c.address}`} className={row}><Fingerprint address={c.address} size={30} /><span className="flex-1">{c.name}</span><span className="font-mono text-xs text-mute">{short(c.address)}</span></Link></li>))}
        {group("In Talon", places.map(([title, href]) => <li key={title}>{href.startsWith("mailto:") ? <a href={href} className={row}><span className="flex-1">{title}</span></a> : <Link href={href} className={row}><span className="flex-1">{title}</span><span className="text-mute"><Icon n="chevron" s={16} /></span></Link>}</li>))}
        {nothing && <p className="mt-6 px-1 text-mute">Nothing matches &ldquo;{text}&rdquo;.</p>}
        {!low && <p className="mt-6 px-1 text-sm text-mute">Find a token, a contact or a setting, or paste an address or name.sol to send to it.</p>}
      </div>
    </main>
  );
}
