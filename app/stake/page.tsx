"use client";
import { useCallback, useEffect, useState } from "react";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { Btn, Field, Header } from "@/components/ui";
import { minimumStake, rentFor, stakes, validators, type StakeAccount, type Validator } from "@/lib/chain";
import { STAKE_SIZE } from "@/lib/stake";
import { formatUnits, parseUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { actOnVault } from "@/lib/vault-client";
import { short, sol, useLive, useWalletState } from "@/lib/wallet";

const LABEL = { activating: "Starting next epoch", active: "Earning", unstaking: "Unstaking, free next epoch", withdrawable: "Ready to withdraw" };
export default function Page() { return <Gate>{(wallet) => <Stake wallet={wallet} />}</Gate>; }
function Stake({ wallet }: { wallet: Stored }) {
  const load = useCallback(() => stakes(wallet.address), [wallet.address]);
  const list = useLive<StakeAccount[]>(load, 30); const state = useWalletState(wallet.address);
  const [adding, setAdding] = useState(false); const [note, setNote] = useState("");
  const done = async (text: string) => { setNote(text); setAdding(false); await new Promise((r) => setTimeout(r, 2000)); await list.refresh(); await state.refresh(); };
  const total = (list.value ?? []).reduce((sum, s) => sum + s.lamports, 0);
  return (
    <main>
      <Header title="Staking" back />
      <div className="space-y-3 px-5">
        <section className="rounded-[32px] card p-5"><p className="text-sm font-medium">Staked</p><p className="mt-1 font-display text-5xl font-semibold leading-tight">{sol(total)}<span className="ml-2 text-xl">SOL</span></p><p className="mt-3 text-sm text-silver">Validators pay rewards each epoch, about 2 days. Unstaking takes until the next one.</p></section>
        {note && <p role="status" className="px-1 text-sm text-silver">{note}</p>}
        {list.value?.map((s) => <Position key={s.address} wallet={wallet} stake={s} done={done} />)}
        {!list.value && <p className="px-1 text-mute">{list.error || "Loading…"}</p>}
        {adding ? <NewStake wallet={wallet} spendable={state.value?.spendable ?? 0} back={() => setAdding(false)} done={done} /> : <Btn disabled={!state.value?.active} onClick={() => { setNote(""); setAdding(true); }}>Stake SOL</Btn>}
        {state.value && !state.value.active && <p className="px-1 text-sm text-warn">Activate your wallet first, from the home screen.</p>}
      </div>
    </main>
  );
}

function Position({ wallet, stake, done }: { wallet: Stored; stake: StakeAccount; done: (note: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const act = stake.status === "withdrawable" ? "Withdraw" : stake.status === "unstaking" ? "" : "Unstake";
  return (
    <section className="rounded-[28px] bg-panel p-5">
      <div className="flex items-center justify-between gap-3"><div><p className="text-[15px] font-medium">{sol(stake.lamports)} SOL</p><p className="text-xs text-mute">{LABEL[stake.status]}{stake.vote && ` · ${short(stake.vote)}`}</p></div>
        {act && !open && <button onClick={() => setOpen(true)} className="rounded-full bg-raised px-4 py-2 text-sm font-semibold">{act}</button>}</div>
      {open && <div className="mt-4"><Sign wallet={wallet} label={act} back={() => setOpen(false)} act={async (key) => {
        await actOnVault(act === "Withdraw" ? { type: "withdrawStake", stake: stake.address, lamports: String(stake.lamports) } : { type: "unstake", stake: stake.address }, [{ vault: wallet, open: key }]);
        setOpen(false);
        await done(act === "Withdraw" ? `${sol(stake.lamports)} SOL is back in your wallet.` : "Unstaking. You can withdraw once it's free.");
      }} /></div>}
    </section>
  );
}

function NewStake({ wallet, spendable, back, done }: { wallet: Stored; spendable: number; back: () => void; done: (note: string) => Promise<void> }) {
  const [list, setList] = useState<Validator[] | null>(null); const [vote, setVote] = useState(""); const [text, setText] = useState("");
  const [least, setLeast] = useState(1); const [rent, setRent] = useState(0); const [fail, setFail] = useState("");
  useEffect(() => { Promise.all([validators(), minimumStake(), rentFor(STAKE_SIZE)]).then(([v, m, r]) => { setList(v); setVote(v[0]?.vote ?? ""); setLeast(Math.max(1, m)); setRent(r); }, (e) => setFail((e as Error).message)); }, []);
  const amount = parseUnits(text, 9);
  const err = text && amount === null ? "Enter an amount in SOL." : amount && amount < BigInt(least) ? `Stake at least ${sol(least)} SOL.` : amount && amount + BigInt(rent) > BigInt(spendable) ? "That's more than your balance, with the account's deposit." : "";
  return (
    <section className="space-y-4 rounded-[28px] border border-line p-5">
      <h2 className="font-display text-lg font-semibold">Stake SOL</h2>
      <Field label={`Amount in SOL (you have ${sol(spendable)})`} inputMode="decimal" placeholder="0" value={text} onChange={(e) => setText(e.target.value)} />
      <div><p className="mb-2 text-sm text-mute">Validator</p>
        {!list ? <p className="text-sm text-mute">{fail || "Loading validators…"}</p> : !list.length ? <p className="text-sm text-mute">No validator with a fair fee is up right now. Try again later.</p> : <div role="radiogroup" aria-label="Validator" className="divide-y divide-line rounded-2xl bg-ink/40">{list.map((v) => (
          <button key={v.vote} role="radio" aria-checked={v.vote === vote} onClick={() => setVote(v.vote)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm">
            <span className="font-mono">{short(v.vote)}</span><span className="text-mute">{v.commission}% fee · {Math.round(v.stake / 1e9).toLocaleString("en-US")} SOL staked</span><span className={`ml-3 h-4 w-4 shrink-0 rounded-full border ${v.vote === vote ? "border-bone bg-bone" : "border-mute"}`} />
          </button>))}</div>}
      </div>
      {err && <p role="alert" className="text-sm text-warn">{err}</p>}
      {amount && !err ? <p className="text-sm text-mute">Solana also keeps {sol(rent)} SOL as the stake account&apos;s deposit. You get it back when you withdraw.</p> : null}
      <Sign wallet={wallet} label="Stake" disabled={!amount || !!err || !vote} back={back} act={async (open) => {
        await actOnVault({ type: "stake", seed: `stake-${Date.now().toString(36)}`, vote, lamports: amount!.toString(), rent: String(rent) }, [{ vault: wallet, open }]);
        await done(`${formatUnits(amount!, 9)} SOL staked. It starts earning next epoch.`);
      }} />
    </section>
  );
}
