"use client";
/** Opening a vault: its rules, then a recovery file that has been tried, then the vault. */
import { useEffect, useState } from "react";
import { FilePick, saveFile } from "@/components/file-pick";
import { Sign } from "@/components/sign";
import { Btn, Fault, Field, Icon, Notice, Screen, Suggest, span } from "@/components/ui";
import { formatUnits, parseUnits } from "@/lib/units";
import { weakness, type Stored } from "@/lib/vault";
import { createRecovery, openRecovery, openVault, recoveryText, vaultCost, type Recovery } from "@/lib/vault-client";
import { sol, useWalletState } from "@/lib/wallet";
import { Heading, Lost, Rows, Waits, message, pause } from "./parts";

export type SetUpStep = "limit" | "file" | "open" | "recover";
export function SetUp({ wallet, step, go, back, done }: { wallet: Stored; step: string; go: (to: SetUpStep) => void; back: () => void; done: () => Promise<void> }) {
  const [limit, setLimit] = useState(""); const [delay, setDelay] = useState(86400);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [recovery, setRecovery] = useState<Recovery | null>(null); const [file, setFile] = useState({ text: "", name: "" }); const [again, setAgain] = useState(""); const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState(false); const [fail, setFail] = useState(""); const [cost, setCost] = useState(0); const state = useWalletState(wallet.address);
  useEffect(() => { vaultCost().then((c) => setCost(c.total), () => {}); }, []);
  const amount = parseUnits(limit, 9);
  const run = async (work: () => Promise<void>) => { setBusy(true); setFail(""); await pause(60); try { await work(); } catch (e) { setFail(message(e)); } setBusy(false); };
  const name = recovery && `talon-recovery-${recovery.vault.slice(0, 6)}.json`;
  if (step === "limit") return (
    <Screen title="Set up a vault" back={back} foot={<Btn disabled={!amount} onClick={() => go("file")}>Continue</Btn>}>
      <Heading>Choose your rules</Heading>
      <div className="mt-6 space-y-6"><Field label="Daily limit in SOL" inputMode="decimal" placeholder="0.5" autoComplete="off" value={limit} onChange={(e) => setLimit(e.target.value)} />
        <div><p className="mb-2 text-sm text-mute">Anything bigger waits</p><Waits value={delay} onChange={setDelay} /></div></div>
      <Fault>{limit && amount === null && "Enter an amount in SOL."}</Fault>
      <p className="mt-5 text-sm text-mute">Pick a wait long enough for you to notice a theft. You can change both later, and give each token a limit of its own.</p>
      <p className="mt-3 text-sm text-mute">A day ends 24 hours after its first payment. The limits of two days can go out close together, at the end of one and the start of the next.</p>
    </Screen>
  );
  if (step === "file" && amount) return (
    <Screen title="Set up a vault" back={busy ? () => {} : back} foot={!recovery
      ? <Btn disabled={busy || !pw || !!weakness(pw) || pw !== pw2} onClick={() => run(async () => { const made = await createRecovery(wallet, pw); saveFile(recoveryText(made), `talon-recovery-${made.vault.slice(0, 6)}.json`); setRecovery(made); setPw(""); setPw2(""); })}>{busy ? "Making your key…" : "Make and save recovery file"}</Btn>
      : <><Btn disabled={busy || !file.name || !again} onClick={() => run(async () => { const opened = await openRecovery(file.text, again); if (opened.key.address !== recovery.key.address) throw new Error("That's a different recovery file. Choose the one you just saved."); setAgain(""); setTested(true); go("open"); })}>{busy ? "Opening…" : "Test recovery file"}</Btn><Btn kind="ghost" disabled={busy} onClick={() => saveFile(recoveryText(recovery), name!)}>Save the file again</Btn></>}>
      <Heading>{recovery ? "Test your recovery file" : "Make your recovery file"}</Heading>
      <p className="mb-6 mt-3 text-silver">{recovery ? "Choose the file you just saved and enter its password. Then keep it somewhere away from this phone." : "It's a second key for emergencies. Use a different password from your wallet's, and never keep the file on this phone."}</p>
      {!recovery ? <div className="space-y-5"><Field label="Recovery password" type="password" autoComplete="new-password" value={pw} onChange={(e) => { setPw(e.target.value); setFail(""); }} /><Suggest use={(words) => { setPw(words); setPw2(""); setFail(""); }} /><Field label="Confirm recovery password" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
        : <div className="space-y-5"><FilePick label="Recovery file" name={file.name} onText={(text, name) => { setFile({ text, name }); setFail(""); }} /><Field label="Recovery password" type="password" autoComplete="off" value={again} onChange={(e) => setAgain(e.target.value)} /></div>}
      <Fault>{fail || (pw && weakness(pw)) || (pw2 && pw !== pw2 && "Passwords don't match.")}</Fault>
    </Screen>
  );
  if (step === "open" && amount && recovery && tested) return (
    <Screen title="Set up a vault" back={back}>
      <Heading>Open your vault</Heading>
      <div className="my-6"><Rows rows={[["Daily limit", `${formatUnits(amount, 9)} SOL`], ["Anything bigger waits", span(delay)], ["Solana keeps as deposit", `${sol(cost)} SOL`]]} /></div>
      <Sign wallet={wallet} label="Open vault" act={async (open) => { await openVault(wallet, recovery, amount, delay, open); await done(); }} />
    </Screen>
  );
  const on = !!state.value?.active;
  return (
    <Screen title="Vault" back="/" foot={<Btn disabled={!on} onClick={() => go("limit")}>Set up a vault</Btn>}>
      <Heading>Savings a thief can&apos;t empty</Heading>
      <p className="mb-6 mt-3 text-silver">Keep spending money in your wallet and the rest here, SOL and tokens. Solana enforces these rules, even against someone who has your key.</p>
      <ul className="divide-y divide-line/60 rounded-[24px] bg-panel px-5">{[["send", "A daily limit", "Small amounts go out at once."], ["clock", "A waiting period", "Anything bigger waits, and you can cancel it."], ["key", "A recovery file", "Freezes the vault and moves it to a new wallet."]].map(([icon, title, text]) => <li key={title} className="flex items-center gap-4 py-4"><Icon n={icon} s={22} /><span><span className="block font-medium">{title}</span><span className="block text-sm text-mute">{text}</span></span></li>)}</ul>
      {state.value && !on && <div className="mt-3"><Notice quiet>Add SOL to turn your wallet on first.</Notice></div>}
      <Lost onClick={() => go("recover")} />
    </Screen>
  );
}
