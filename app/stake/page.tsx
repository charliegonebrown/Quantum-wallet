"use client";
import { useCallback, useEffect, useState } from "react";
import { Big } from "@/components/balance-card";
import { Gate } from "@/components/gate";
import { Sign } from "@/components/sign";
import { Avatar, Btn, Chip, Fault, Field, Icon, Loading, Notice, Screen } from "@/components/ui";
import { useSteps } from "@/lib/back";
import { minimumStake, rentFor, stakes, validators, type StakeAccount, type Validator } from "@/lib/chain";
import { STAKE_SIZE } from "@/lib/stake";
import { formatUnits, parseUnits, plainUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { actOnVault } from "@/lib/vault-client";
import { short, sol, useLive, useWalletState } from "@/lib/wallet";

const LABEL = { activating: "Starting next epoch", active: "Earning", unstaking: "Unstaking, free next epoch", withdrawable: "Ready to withdraw" };
export default function Page() { return <Gate>{(wallet) => <Stake wallet={wallet} />}</Gate>; }
function Stake({ wallet }: { wallet: Stored }) {
  const load = useCallback(() => stakes(wallet.address), [wallet.address]);
  const list = useLive<StakeAccount[]>(load, 30, `stakes/${wallet.address}`), state = useWalletState(wallet.address);
  const { step, go, home } = useSteps<"list" | "new">("list"); const [note, setNote] = useState("");
  const done = async (text: string) => { setNote(text); await new Promise((r) => setTimeout(r, 2000)); await list.refresh(); await state.refresh(); };
  const total = list.value?.reduce((sum, s) => sum + BigInt(s.lamports), 0n), on = !!state.value?.active;
  if (step === "new") return <NewStake wallet={wallet} spendable={state.value?.sendable ?? 0} back={home} done={async (text) => { home(); await done(text); }} />;
  return (
    <Screen title="Staking" back="/" foot={<Btn disabled={!on} onClick={() => { setNote(""); go("new"); }}>Stake SOL</Btn>}>
      <section className="card rounded-[28px] p-5"><p className="mb-2 text-sm text-silver">Staked</p><Big units={total} /><p className="mt-4 text-sm text-silver">Validators pay rewards every epoch, about 2 days. Unstaking takes until the next one.</p></section>
      {state.value && !on && <div className="mt-3"><Notice quiet>Add SOL to turn your wallet on first.</Notice></div>}
      {note && <p role="status" className="mt-4 px-1 text-sm text-silver">{note}</p>}
      <div className="mt-3 space-y-3">{list.value?.map((s) => <Position key={s.address} wallet={wallet} stake={s} done={done} />)}</div>
      {!list.value && (list.error ? <p className="mt-4 px-1 text-mute">{list.error}</p> : <div className="mt-3"><Loading rows={1} /></div>)}
    </Screen>
  );
}

function Position({ wallet, stake, done }: { wallet: Stored; stake: StakeAccount; done: (note: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const act = stake.status === "withdrawable" ? "Withdraw" : stake.status === "unstaking" ? "" : "Unstake";
  return (
    <section className="rounded-[24px] bg-panel p-5">
      <div className="flex items-center gap-3"><Avatar address={stake.vote ?? stake.address} /><div className="min-w-0 flex-1"><p className="font-medium">{sol(stake.lamports)} SOL</p><p className="text-sm text-mute">{LABEL[stake.status]}</p></div>
        {act && !open && <Chip onClick={() => setOpen(true)}>{act}</Chip>}</div>
      {open && <div className="mt-4"><Sign wallet={wallet} label={act} back={() => setOpen(false)} act={async (key) => {
        await actOnVault(act === "Withdraw" ? { type: "withdrawStake", stake: stake.address, lamports: String(stake.lamports) } : { type: "unstake", stake: stake.address }, [{ vault: wallet, open: key }]);
        setOpen(false);
        await done(act === "Withdraw" ? `${sol(stake.lamports)} SOL is back in your wallet.` : "Unstaking. You can withdraw once it's free.");
      }} /></div>}
    </section>
  );
}

/** 45.2M: enough to compare validators by. */
const large = (lamports: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(lamports / 1e9);
function NewStake({ wallet, spendable, back, done }: { wallet: Stored; spendable: number; back: () => void; done: (note: string) => Promise<void> }) {
  const [list, setList] = useState<Validator[] | null>(null); const [vote, setVote] = useState(""); const [text, setText] = useState(""); const [all, setAll] = useState(false);
  const [least, setLeast] = useState(1); const [rent, setRent] = useState(0); const [fail, setFail] = useState("");
  useEffect(() => { Promise.all([validators(), minimumStake(), rentFor(STAKE_SIZE)]).then(([v, m, r]) => { setList(v); setVote(v[0]?.vote ?? ""); setLeast(Math.max(1, m)); setRent(r); }, (e) => setFail((e as Error).message)); }, []);
  const amount = parseUnits(text, 9), most = BigInt(Math.max(0, spendable - rent));
  const err = text && amount === null ? "Enter an amount in SOL." : amount && amount < BigInt(least) ? `Stake at least ${sol(least)} SOL.` : amount && amount > most ? "That's more than your balance, with the account's deposit." : "";
  return (
    <Screen title="Stake SOL" back={back}>
      <Field label={`Amount in SOL (you have ${sol(spendable)})`} inputMode="decimal" placeholder="0" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} side={most >= BigInt(least) && rent ? <Chip onClick={() => setText(plainUnits(most, 9))}>Max</Chip> : undefined} />
      <Fault>{err}</Fault>
      <h2 className="mb-1 mt-7 text-sm text-mute">Validator</h2>
      {!list ? (fail ? <p className="text-mute">{fail}</p> : <Loading label="Loading validators" />) : !list.length ? <p className="text-mute">No validator with a fair fee is up right now. Try again later.</p> : (
        <div role="radiogroup" aria-label="Validator">{(all ? list : list.filter((v) => v.vote === vote)).map((v) => (
          <button key={v.vote} type="button" role="radio" aria-checked={v.vote === vote} onClick={() => { setVote(v.vote); setAll(false); }} className="flex w-full items-center gap-3 py-3 text-left">
            <Avatar address={v.vote} /><span className="min-w-0 flex-1"><span className="block font-mono text-[15px]">{short(v.vote)}</span><span className="block text-sm text-mute">{v.commission}% fee, {large(v.stake)} SOL staked</span></span>
            {v.vote === vote && <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-bone text-ink"><Icon n="check" s={14} /></span>}</button>))}</div>
      )}
      {!!list?.length && !all && <button type="button" onClick={() => setAll(true)} className="min-h-11 text-sm font-semibold text-silver">Choose another validator</button>}
      {amount && !err ? <p className="mt-5 text-sm text-mute">Solana also keeps {sol(rent)} SOL as the stake account&apos;s deposit. You get it back when you withdraw.</p> : null}
      <div className="mt-6"><Sign wallet={wallet} label="Stake" disabled={!amount || !!err || !vote} act={async (open) => {
        await actOnVault({ type: "stake", seed: `stake-${Date.now().toString(36)}`, vote, lamports: amount!.toString(), rent: String(rent) }, [{ vault: wallet, open }]);
        await done(`${formatUnits(amount!, 9)} SOL staked. It starts earning next epoch.`);
      }} /></div>
    </Screen>
  );
}
