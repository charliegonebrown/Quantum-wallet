"use client";
import Link from "next/link";
import { useState } from "react";
import { Gate } from "@/components/gate";
import { Scanner } from "@/components/scanner";
import { Btn, Field, Fingerprint, Header, Icon } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { removeContact, saveContact, useContacts } from "@/lib/contacts";
import { short } from "@/lib/wallet";
export default function Page() { return <Gate>{() => <Contacts />}</Gate>; }
function Contacts() {
  const contacts = useContacts(); const [name, setName] = useState(""); const [address, setAddress] = useState("");
  const [scan, setScan] = useState(false); const [fail, setFail] = useState("");
  const add = () => { try { saveContact(name, address); setName(""); setAddress(""); setFail(""); } catch (e) { setFail((e as Error).message); } };
  return (
    <main>
      {scan && <Scanner onClose={() => setScan(false)} onScan={(s) => { setAddress(s.address); setScan(false); }} />}
      <Header title="Contacts" back />
      <div className="space-y-3 px-5">
        {contacts.length > 0 && <ul className="divide-y divide-line rounded-[32px] bg-panel px-5 py-2">
          {contacts.map((c) => (
            <li key={c.address} className="flex items-center gap-3 py-3">
              <Link href={`/send?to=${c.address}`} className="flex min-w-0 flex-1 items-center gap-3"><Fingerprint address={c.address} size={40} /><span className="min-w-0"><span className="block truncate text-[15px] font-medium">{c.name}</span><span className="block font-mono text-xs text-mute">{short(c.address)}</span></span></Link>
              <button onClick={() => removeContact(c.address)} aria-label={`Remove ${c.name}`} className="grid h-10 w-10 place-items-center rounded-full text-mute"><Icon n="trash" s={18} /></button>
            </li>
          ))}
        </ul>}
        <section className="space-y-4 rounded-[32px] border border-line p-5">
          <h2 className="font-display text-lg font-semibold">Add a contact</h2>
          <Field label="Name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <Field label="Address" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="Paste a Solana address" spellCheck={false} autoCapitalize="none" autoComplete="off" />
          {(fail || (address && !isAddress(address))) && <p role="alert" className="text-sm text-warn">{fail || "Enter a valid Solana address."}</p>}
          <div className="grid grid-cols-2 gap-2"><Btn kind="ghost" onClick={() => setScan(true)}><Icon n="scan" s={18} />Scan</Btn><Btn disabled={!name.trim() || !isAddress(address)} onClick={add}>Save</Btn></div>
        </section>
        <p className="px-1 text-sm text-mute">Contacts stay on this device. Your backup file doesn&apos;t include them.</p>
      </div>
    </main>
  );
}
