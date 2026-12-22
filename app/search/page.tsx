"use client";
import { Link } from "@/components/link";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Row } from "@/components/settings";
import { TokenRow } from "@/components/token-row";
import { Avatar, Icon, Screen } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { readMint } from "@/lib/chain";
import { useContacts } from "@/lib/contacts";
import { isSolName, resolveName } from "@/lib/names";
import { supportLink } from "@/lib/support";
import type { Stored } from "@/lib/vault";
import { setWatched, useWatched } from "@/lib/watched";
import { explorer, short, useTokens } from "@/lib/wallet";

/** Places in the app, found by the words people use for them. */
const PLACES: [string, string, string, string][] = [
  ["Back up your wallet", "/settings/backup", "download", "backup file restore recovery password"],
  ["App lock and fingerprint", "/settings/security", "lock", "lock fingerprint passkey timer security"],
  ["Change your password", "/settings/password", "key", "password change reset"],
  ["How quantum-safe is this?", "/settings/quantum", "shield", "quantum falcon safe security"],
  ["Network", "/settings/network", "globe", "devnet mainnet network status"],
  ["Contacts", "/contacts", "person", "contacts address book people"],
  ["Tokens", "/tokens", "coins", "tokens hide import close spam"],
  ["Connected apps", "/apps", "link", "apps sites connect dapp"],
  ["Signed messages", "/message", "pen", "sign message verify proof"],
  ["Staking", "/stake", "stake", "stake earn validator yield"],
  ["Vault", "/vault", "vault", "vault limit recovery stolen"],
  ["Collectibles", "/nfts", "image", "nft collectibles"],
  ["Install Talon", "/settings/install", "phone", "install home screen app"],
  ["Get test SOL", "/explore", "drop", "faucet airdrop test sol free"],
  ["Contact support", supportLink(), "mail", "help support email contact"],
];
/** What most people look for, before they type. */
const USUAL = ["Get test SOL", "Contacts", "Back up your wallet", "Staking"];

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
  const places = low ? PLACES.filter(([title, , , words]) => `${title} ${words}`.toLowerCase().includes(low)).slice(0, 5) : PLACES.filter(([title]) => USUAL.includes(title));
  const target = isAddress(text) ? text : named?.address;
  const nothing = low && !target && !named && !tokens.length && !people.length && !places.length;
  const heading = (title: string) => <h2 className="mb-1 mt-7 px-1 text-sm text-mute">{title}</h2>;
  const list = "divide-y divide-line/60 overflow-hidden rounded-[24px] bg-panel";
  return (
    <Screen title="Search" back="/">
      <label className="flex h-14 items-center gap-3 rounded-full bg-panel px-5"><span className="text-mute"><Icon n="search" /></span>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" placeholder="Search, or paste an address" spellCheck={false} autoCapitalize="none" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-base text-bone outline-none" /></label>
      {target && <section>{heading(named ? named.name : "Address")}
        <div className="flex items-center gap-3 px-1 py-3"><Avatar address={target} /><span className="font-mono text-[15px]">{short(target)}</span></div>
        <ul className={list}>
          {mint ? <Row icon={watched.includes(mint.mint) ? "eyeOff" : "plus"} label={watched.includes(mint.mint) ? `Watching ${mint.symbol}. Stop watching` : `Import ${mint.symbol} as a token`} onClick={() => setWatched(mint.mint, !watched.includes(mint.mint))} /> : <Row icon="send" label="Send to this address" href={`/send?to=${target}`} />}
          <Row icon="globe" label="See it on Solana Explorer" href={explorer("address", target)} />
        </ul></section>}
      {named?.error && <p role="alert" className="mt-4 px-1 text-sm text-warn">{named.error}</p>}
      {tokens.length > 0 && <section>{heading("Tokens")}{tokens.map((t) => <TokenRow key={t.mint} mint={t.mint} symbol={t.known ? t.symbol : undefined} name={t.known ? t.name : t.symbol} amount={t.amount} decimals={t.decimals} />)}</section>}
      {people.length > 0 && <section>{heading("Contacts")}{people.map((c) => <Link key={c.address} href={`/send?to=${c.address}`} className="flex items-center gap-3 px-1 py-3"><Avatar address={c.address} /><span className="min-w-0 flex-1 truncate font-medium">{c.name}</span><span className="font-mono text-sm text-mute">{short(c.address)}</span></Link>)}</section>}
      {places.length > 0 && <section>{heading(low ? "In Talon" : "Often looked for")}<ul className={list}>{places.map(([title, href, icon]) => <Row key={title} icon={icon} label={title} href={href} />)}</ul></section>}
      {nothing && <p className="mt-7 px-1 text-mute">Nothing matches &ldquo;{text}&rdquo;.</p>}
    </Screen>
  );
}
