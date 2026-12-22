"use client";
import { useState } from "react";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { AddressBlock, Avatar, Btn, Fault, Icon, Pills, Screen } from "@/components/ui";
import { useContacts } from "@/lib/contacts";
import { copyText } from "@/lib/copy";
import { MAX_MESSAGE, checkMessage, signMessage } from "@/lib/message";
import type { Stored } from "@/lib/vault";

const area = "mt-2 block h-40 w-full resize-none rounded-2xl border border-raised bg-ink p-4 text-base text-bone outline-none focus:border-silver";
export default function Page() { return <Gate>{(wallet) => <Messages wallet={wallet} />}</Gate>; }
function Messages({ wallet }: { wallet: Stored }) {
  const [tab, setTab] = useState<"Sign" | "Check">("Sign");
  return (
    <Screen title="Signed messages" back="/settings">
      <Pills options={["Sign", "Check"] as const} value={tab} onChange={setTab} />
      <div className="mt-6">{tab === "Sign" ? <SignTab wallet={wallet} /> : <CheckTab />}</div>
    </Screen>
  );
}

function SignTab({ wallet }: { wallet: Stored }) {
  const [text, setText] = useState(""); const [out, setOut] = useState(""); const [copied, setCopied] = useState("");
  if (out) return (
    <div className="space-y-4">
      <p role="status" className="flex items-center gap-2 font-display text-2xl font-semibold"><Icon n="check" />Signed</p>
      <p className="text-silver">Send all of this to whoever asked. They can check it in Talon, under Check. It proves your wallet signed these exact words, and it can&apos;t move any money.</p>
      <textarea aria-label="Signed message" readOnly value={out} className={`${area} h-56 font-mono !text-xs`} />
      <Btn onClick={async () => setCopied(await copyText(out) ? "Copied" : "Couldn't copy. Select the text above instead.")}><Icon n="copy" />{copied || "Copy"}</Btn>
      <Btn kind="ghost" onClick={() => { setOut(""); setText(""); setCopied(""); }}>Sign another</Btn>
    </div>
  );
  return (
    <div className="space-y-4">
      <label className="block text-sm text-mute">Message<textarea value={text} maxLength={MAX_MESSAGE} onChange={(e) => setText(e.target.value)} placeholder="What you want to prove you wrote" className={area} /></label>
      <p className="text-sm text-mute">Only sign words you understand. A signed message can&apos;t move money, but it can be shown to others as yours.</p>
      <Sign wallet={wallet} label="Sign message" doing="Signing…" disabled={!text.trim()} act={async (open) => setOut(await signMessage(wallet, text, open))} />
    </div>
  );
}

function CheckTab() {
  const contacts = useContacts();
  const [text, setText] = useState(""); const [result, setResult] = useState<{ address: string; message: string } | null>(null); const [fail, setFail] = useState("");
  const check = () => { setResult(null); setFail(""); try { setResult(checkMessage(text.trim())); } catch (e) { setFail((e as Error).message); } };
  const who = result && contacts.find((c) => c.address === result.address);
  return (
    <div className="space-y-4">
      <label className="block text-sm text-mute">Signed message<textarea value={text} onChange={(e) => { setText(e.target.value); setResult(null); setFail(""); }} placeholder="Paste the whole signed message" spellCheck={false} className={`${area} font-mono text-xs`} /></label>
      <Btn disabled={!text.trim()} onClick={check}>Check</Btn>
      <Fault>{fail}</Fault>
      {result && (
        <section role="status" className="space-y-4 rounded-[24px] bg-panel p-5">
          <p className="flex items-center gap-2 font-medium"><Icon n="check" s={18} />Signed by {who ? who.name : "this wallet"}</p>
          <div className="flex items-start gap-3"><Avatar address={result.address} /><AddressBlock address={result.address} /></div>
          <p className="whitespace-pre-wrap break-words rounded-2xl bg-ink p-4">{result.message}</p>
          <p className="text-sm text-mute">Check the address is the one you expect. Anyone can sign messages from their own wallet.</p>
        </section>
      )}
    </div>
  );
}
