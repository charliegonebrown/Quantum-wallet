"use client";
import { Link } from "@/components/link";
import { useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Scanner } from "@/components/scanner";
import { Avatar, Btn, Fault, Field, Icon, IconBtn, Screen } from "@/components/ui";
import { isAddress } from "@/lib/account";
import { useSteps } from "@/lib/back";
import { removeContact, saveContact, useContacts } from "@/lib/contacts";
import { short } from "@/lib/wallet";
export default function Page() { return <Gate>{() => <Contacts />}</Gate>; }
function Contacts() {
  const contacts = useContacts(), { step, go, back, home } = useSteps<"list" | "add" | "scan">("list"); const [name, setName] = useState(""); const [address, setAddress] = useState(""); const [fail, setFail] = useState(""); const [arrived, setArrived] = useState(false);
  // Arriving with an address to save, such as from a transaction.
  useEffect(() => { const add = new URLSearchParams(location.search).get("add"); if (add && isAddress(add)) { setAddress(add); setArrived(true); go("add", true); } }, [go]);
  const open = (n: string, a: string) => { setName(n); setAddress(a); setFail(""); setArrived(false); go("add"); };
  const save = () => { try { saveContact(name, address); home(); } catch (e) { setFail((e as Error).message); } };
  const known = contacts.some((c) => c.address === address);
  if (step === "scan") return <Scanner onClose={back} onScan={(s) => { setAddress(s.address); back(); }} />;
  if (step === "add") return (
    <Screen title={known ? "Edit contact" : "New contact"} back={arrived ? "/settings" : home} foot={<><Btn disabled={!name.trim() || !isAddress(address)} onClick={save}>Save</Btn>{known && <Btn kind="ghost" onClick={() => { removeContact(address); home(); }}><Icon n="trash" />Remove</Btn>}</>}>
      <div className="space-y-5">
        <Field label="Name" value={name} maxLength={30} autoComplete="off" onChange={(e) => { setName(e.target.value); setFail(""); }} />
        <Field label="Address" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="Paste a Solana address" spellCheck={false} autoCapitalize="none" autoComplete="off" side={<button type="button" onClick={() => go("scan")} aria-label="Scan a QR code" className="grid h-11 w-11 shrink-0 place-items-center"><Icon n="scan" /></button>} />
      </div>
      <Fault>{fail || (address && !isAddress(address) ? "Enter a valid Solana address." : "")}</Fault>
    </Screen>
  );
  return (
    <Screen title="Contacts" back="/settings" foot={<Btn onClick={() => open("", "")}><Icon n="plus" />Add a contact</Btn>}>
      {contacts.length ? <ul>{contacts.map((c) => (
        <li key={c.address} className="flex items-center gap-1 py-2.5"><Link href={`/send?to=${c.address}`} aria-label={`Send to ${c.name}`} className="flex min-w-0 flex-1 items-center gap-3"><Avatar address={c.address} /><span className="min-w-0"><span className="block truncate font-medium">{c.name}</span><span className="block font-mono text-sm text-mute">{short(c.address)}</span></span></Link>
          <IconBtn icon="pen" label={`Edit ${c.name}`} onClick={() => open(c.name, c.address)} plain /></li>
      ))}</ul> : <p className="text-mute">Save people you pay often, and send to them by name.</p>}
      <p className="mt-6 text-sm text-mute">Contacts stay on this device. Your backup file doesn&apos;t include them.</p>
    </Screen>
  );
}
