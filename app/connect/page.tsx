"use client";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { useEffect, useRef, useState } from "react";
import { Activate, Gate } from "@/components/gate";
import { LoadingScreen } from "@/components/loader";
import { Sign } from "@/components/sign";
import { Behind, useOpenLock } from "@/components/lock";
import { Mark } from "@/components/mark";
import { Avatar, Btn, Icon, Notice } from "@/components/ui";
import { Changed, addSite, importTransaction, isConnected, lookAt, signApp } from "@/lib/app-client";
import type { AppChanges } from "@/lib/app-tx";
import { NETWORK } from "@/lib/network";
import { KNOWN } from "@/lib/token";
import { formatUnits } from "@/lib/units";
import type { Stored } from "@/lib/vault";
import { NETWORK_FEE } from "@/lib/account";
import { hearPhone, leavePhone, tellPhone } from "@/lib/phone";
import { MEMOS, isNonce, noteFor, rememberSignIn } from "@/lib/sign-in";
import { deliver, outcome, short, useWalletState } from "@/lib/wallet";

type Asked = { id: string } & ({ type: "connect" } | { type: "sign-in"; nonce: string } | { type: "message" } | { type: "send"; address: string; transaction: string });
/** Only Talon's Android app says these: an app's name, which Solana the site is on, and which of several transactions this is. */
type Phone = { name?: string; chain?: string; part?: string };
type Reply = { address?: string; signature?: string; error?: string };
type Request = Asked & { origin: string; answer: (body: Reply) => void; phone?: Phone };

/** What a site asks, once every part of it is what it should be. */
function read(m: any): Asked | null {
  if (!m || m.talon !== "request" || typeof m.id !== "string") return null;
  if (m.type === "connect" || m.type === "message") return { id: m.id, type: m.type };
  if (m.type === "sign-in" && isNonce(m.nonce)) return { id: m.id, type: "sign-in", nonce: m.nonce };
  if (m.type === "send" && typeof m.transaction === "string" && m.transaction.length <= 8000 && typeof m.address === "string") return { id: m.id, type: "send", address: m.address, transaction: m.transaction };
  return null;
}
const isOrigin = (text: unknown): text is string => { try { return typeof text === "string" && new URL(text).origin === text; } catch { return false; } };
/** Another app on the phone, as Android names it. */
const isApp = (text: unknown): text is string => typeof text === "string" && /^android-app:\/\/[\w.]{1,255}$/.test(text);
const words = (text: unknown) => (typeof text === "string" && text ? text.slice(0, 60) : undefined);
/** Who asks, in words: a site by its address, an app by its name, with its address beside it. */
function asker({ origin, phone }: Request) {
  const app = isApp(origin), address = origin.replace(/^[a-z-]+:\/\//, "");
  return { app, who: app ? "app" : "site", address, host: (app && phone?.name) || address };
}

/** The window another site opens to ask Talon something. It answers only that site. */
export default function Page() {
  const [request, setRequest] = useState<Request | null>(null); const [alone, setAlone] = useState(false); const [late, setLate] = useState(false); const [signed, setSigned] = useState("");
  useEffect(() => {
    const opener: Window | null = window.opener;
    // Talon's Android app opened it, for a site in the phone's browser or for another app.
    if (!opener && location.hash === "#app") {
      const quiet = setTimeout(() => setLate(true), 5_000);
      const stop = hearPhone((m) => {
        if (m?.talon === "silent") return setLate(true);
        const asked = read(m);
        if (!asked || !(isOrigin(m.origin) || isApp(m.origin))) return;
        clearTimeout(quiet);
        setRequest({ ...asked, origin: m.origin, phone: { name: words(m.name), chain: words(m.chain), part: words(m.part) }, answer: (body) => tellPhone(asked.id, body) });
      });
      return () => { clearTimeout(quiet); stop(); };
    }
    // Talon's extension opened this window, or the site itself did. The browser says who a message is
    // from: a site's comes from its own window, with its origin. The extension's comes from this very
    // page, where no site can speak, and names the site it is for, as the browser told the extension.
    const extension = !opener && location.hash === "#extension";
    if (!opener && !extension) return setAlone(true);
    const from = opener ?? window;
    const heard = (e: MessageEvent) => {
      const asked = read(e.data), origin = extension ? e.data?.origin : e.origin;
      if (e.source !== from || (extension && e.origin !== location.origin) || !asked || !isOrigin(origin)) return;
      setRequest({ ...asked, origin, answer: (body) => from.postMessage({ talon: "answer", id: asked.id, ...body }, extension ? location.origin : origin) });
    };
    addEventListener("message", heard);
    from.postMessage({ talon: "ready" }, extension ? location.origin : "*");
    return () => removeEventListener("message", heard);
  }, []);
  if (alone) return <Alone say="Apps open this page to ask Talon something. There's nothing to do here on its own."><Btn href="/">Go to wallet</Btn></Alone>;
  // A site needs Chrome's leave to reach an app, and Chrome asks for it on the site, which is behind this.
  if (!request && late) return <Alone say="Nothing has come through yet. Go back to the site. If Chrome asks to reach other apps on this device, allow it, and connect again."><Btn onClick={leavePhone}>Go back</Btn></Alone>;
  if (!request) return <main className="flex flex-1 flex-col"><LoadingScreen label="Waiting for the app…" /></main>;
  // What needs the password itself comes without the lock, so that nobody types it twice. Once that is given, the lock is back.
  const connect = request.type === "connect";
  return (
    <Behind when={connect || signed === request.id} asks={`${asker(request).host} ${connect ? "wants to connect" : "asks you to approve"}`}>
      <Gate>{(wallet) => <Answer key={request.id} wallet={wallet} request={request} signed={() => setSigned(request.id)} />}</Gate>
    </Behind>
  );
}

const Alone = ({ say, children }: { say: string; children: React.ReactNode }) => (
  <main className="flex flex-1 flex-col items-center justify-center px-5 text-center"><Mark size={84} /><p className="mb-6 mt-6 text-silver">{say}</p>{children}</main>
);

function Answer({ wallet, request, signed }: { wallet: Stored; request: Request; signed: () => void }) {
  const answered = useRef(false); const [over, setOver] = useState<string | null>(null);
  const { phone } = request;
  const answer = (body: Reply) => {
    if (answered.current) return; answered.current = true;
    request.answer(body);
    // On a phone, the site may have more to ask. Its app closes this once the site is done.
    if (phone) setOver(body.signature ? "Sent" : body.address ? "Connected" : "");
    else setTimeout(() => window.close(), 300);
  };
  useEffect(() => {
    const leave = () => { if (!answered.current && window.opener) request.answer({ error: "You declined in Talon." }); };
    addEventListener("pagehide", leave);
    return () => removeEventListener("pagehide", leave);
  }, [request]);
  const { app, who, address, host } = asker(request);
  if (over !== null) return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 text-center">
      <Mark size={84} />
      {over && <p role="status" className="mt-6 flex items-center gap-2 font-display text-2xl font-semibold"><Icon n="check" />{over}</p>}
      <p className="mb-8 mt-3 text-silver">Going back to {host}…</p>
      <Btn kind="ghost" onClick={leavePhone}>Back to the {who}</Btn>
    </main>
  );
  const site = (
    <div className="card rounded-[28px] p-5">
      <p className="text-sm text-silver">{{ connect: `This ${who} wants to connect`, "sign-in": `This ${who} wants you to sign in`, message: `This ${who} wants a signed message`, send: `This ${who} asks you to approve` }[request.type]}</p>
      <p className="mt-1 break-all font-display text-2xl font-semibold">{host}</p>
      {host !== address && <p className="mt-1 break-all font-mono text-sm text-mute">{address}</p>}
      {phone?.part && <p className="mt-2 text-sm text-silver">Transaction {phone.part}</p>}
      {!app && !request.origin.startsWith("https://") && <p className="mt-2 text-sm text-warn">Not a secure (https) site.</p>}
    </div>
  );
  return (
    <main className="safe-top flex-1 px-5 pb-8">
      <div className="mb-5 mt-1 flex items-center gap-2.5"><Mark size={28} /><span className="font-display text-lg font-semibold">Talon</span></div>
      {site}
      {request.type === "connect" ? <Connect wallet={wallet} answer={answer} origin={request.origin} chain={phone?.chain} /> : request.type === "message" ? <Message who={who} answer={answer} /> : request.type === "sign-in" ? <SignIn wallet={wallet} answer={answer} origin={request.origin} host={host} nonce={request.nonce} /> : <Send wallet={wallet} request={request} answer={answer} signed={signed} />}
    </main>
  );
}

/** Which wallet it is about, and what the site gets. */
const About = ({ wallet, points }: { wallet: Stored; points: string[] }) => (
  <>
    <div className="mt-3 flex items-center gap-3 rounded-[24px] bg-panel p-5"><Avatar address={wallet.address} /><div><p className="font-medium">{wallet.name ?? "Your wallet"}</p><p className="font-mono text-sm text-mute">{short(wallet.address)}</p></div></div>
    <ul className="mt-5 space-y-3 px-1 text-silver">{points.map((p) => <li key={p} className="flex gap-3"><span className="mt-0.5 shrink-0"><Icon n="check" s={18} /></span>{p}</li>)}</ul>
  </>
);
/** Nothing can be signed before the wallet is on: this turns it on, or says what it needs first. */
function On({ wallet, close, children }: { wallet: Stored; close: () => void; children: React.ReactNode }) {
  const state = useWalletState(wallet.address);
  if (state.value?.active) return <>{children}</>;
  return (
    <div className="space-y-4">
      {state.value ? <Activate wallet={wallet} state={state.value} done={state.refresh} /> : <p className="px-1 text-mute" aria-busy={!state.error}>{state.error || "Looking at your wallet…"}</p>}
      <Btn kind="ghost" onClick={close}>Cancel</Btn>
    </div>
  );
}

/** Signs in with a note on Solana, which Talon writes itself: the site only gives a code to put in it. */
function SignIn({ wallet, origin, host, nonce, answer }: { wallet: Stored; origin: string; host: string; nonce: string; answer: (b: Reply) => void }) {
  const no = () => answer({ error: "You declined in Talon." });
  const act = async (open: () => Promise<Uint8Array>) => {
    const note = new TransactionInstruction({ programId: new PublicKey([...MEMOS][0]), keys: [{ pubkey: new PublicKey(wallet.address), isSigner: true, isWritable: false }], data: Buffer.from(await noteFor(origin, wallet.address, nonce)) });
    const signed = await signApp(wallet, [note], null, open), signature = await deliver(signed, wallet.address);
    if (!signature) throw new Error("The note was written, but Talon lost the receipt. Try again.");
    if ((await outcome(signature, signed, wallet.address)) === "failed") throw new Error("Solana refused the note. Try again.");
    rememberSignIn(signature, host);
    addSite(origin, wallet.address);
    answer({ address: wallet.address, signature });
  };
  return (
    <>
      <About wallet={wallet} points={["It shows this site that the wallet is yours. Nothing moves.", `Talon writes a short note on Solana, for the ${formatUnits(NETWORK_FEE, 9)} SOL network fee. The note doesn't name the site.`, "The site sees this wallet's address and balances, and can ask you to approve transactions."]} />
      <div className="mt-6"><On wallet={wallet} close={no}><Sign wallet={wallet} label="Sign in" doing="Signing in…" act={act} back={no} /></On></div>
    </>
  );
}

/** Sites that ask to spend without a limit ask for the largest number there is, or about half of it. */
const NO_LIMIT = 1n << 62n;
/** The Solana that a site is on, when it isn't Talon's. */
const elsewhere = (chain?: string) => (chain && chain !== NETWORK.chain ? chain.replace("solana:", "") : "");

/** On a phone, sites ask any wallet for a signed message. They check it with an ordinary key, which Talon's isn't. */
const Message = ({ who, answer }: { who: string; answer: (b: Reply) => void }) => (
  <div className="mt-4 space-y-4">
    <Notice quiet>It would check the message with an ordinary key, and yours is Falcon-512. Try to connect without signing in, if this {who} lets you.</Notice>
    <Btn onClick={() => answer({ error: "Talon can't sign messages for other sites." })}>Back to the {who}</Btn>
  </div>
);

function Connect({ wallet, origin, chain, answer }: { wallet: Stored; origin: string; chain?: string; answer: (b: Reply) => void }) {
  return (
    <>
      <About wallet={wallet} points={["It sees this wallet's address and balances.", "It can ask you to approve transactions. Nothing moves unless you approve it here, in Talon."]} />
      {elsewhere(chain) && <p className="mt-5 px-1 text-silver">It runs on Solana&apos;s {elsewhere(chain)}. You can connect, but Talon can&apos;t send anything there yet.</p>}
      <p className="mt-5 px-1 text-sm text-mute">Talon runs on devnet, so don&apos;t have real SOL or tokens sent to this address. Only connect to sites you trust. You can disconnect in Settings, under Connected apps.</p>
      <div className="mt-6 space-y-2"><Btn onClick={() => { addSite(origin, wallet.address); answer({ address: wallet.address }); }}>Connect</Btn><Btn kind="ghost" onClick={() => answer({ error: "You declined in Talon." })}>Cancel</Btn></div>
    </>
  );
}

function Send({ wallet, request, answer, signed }: { wallet: Stored; request: Extract<Request, { type: "send" }>; answer: (b: Reply) => void; signed: () => void }) {
  const [ixs, setIxs] = useState<TransactionInstruction[] | null>(null); const [why, setWhy] = useState("");
  const no = () => answer({ error: "You declined in Talon." });
  useEffect(() => {
    if (request.address !== wallet.address || !isConnected(request.origin, wallet.address)) return answer({ error: "not-connected" });
    const chain = elsewhere(request.phone?.chain);
    if (chain) return setWhy(`This is for Solana's ${chain}, and Talon is on devnet for now. Nothing was signed.`);
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(request.transaction), (c) => c.charCodeAt(0)); } catch { return setWhy("The app sent something that isn't a Solana transaction."); }
    importTransaction(wallet, bytes, request.origin).then(setIxs, (e) => setWhy((e as Error).message));
  }, [request, wallet]); // eslint-disable-line react-hooks/exhaustive-deps
  if (why) return (
    <div className="mt-4 space-y-4"><Notice>{why}</Notice><Btn kind="ghost" onClick={() => answer({ error: why })}>Close</Btn></div>
  );
  if (!ixs) return <p className="mt-6 text-mute" aria-busy="true">Reading the transaction…</p>;
  const notes = ixs.filter((ix) => MEMOS.has(ix.programId.toBase58())).map((ix) => new TextDecoder().decode(ix.data));
  return (
    <div className="mt-4 space-y-4">
      {notes.length > 0 && (
        <section aria-label="Note" className="rounded-[24px] bg-panel p-5">
          <p className="text-sm text-mute">It writes this note on Solana, for anyone to read</p>
          {notes.map((note, i) => <p key={i} className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words">{note}</p>)}
        </section>
      )}
      <On wallet={wallet} close={no}><Review wallet={wallet} ixs={ixs} answer={answer} signed={signed} refuse={setWhy} no={no} /></On>
    </div>
  );
}

/** What Solana says it would do, and the password or fingerprint that approves exactly that. Until then, nothing is signed. */
function Review({ wallet, ixs, answer, signed: tell, refuse, no }: { wallet: Stored; ixs: TransactionInstruction[]; answer: (b: Reply) => void; signed: () => void; refuse: (why: string) => void; no: () => void }) {
  const unlock = useOpenLock(); const [changes, setChanges] = useState<AppChanges | null>(null); const [sent, setSent] = useState(false);
  useEffect(() => { lookAt(wallet, ixs).then(setChanges, (e) => refuse((e as Error).message)); }, [wallet.address, ixs]); // eslint-disable-line react-hooks/exhaustive-deps
  if (sent) return <p role="status" className="flex items-center gap-2 font-display text-2xl font-semibold"><Icon n="check" />Sent</p>;
  if (!changes) return <p className="px-1 text-mute" aria-busy="true">Asking Solana what this does…</p>;
  const approve = async (open: () => Promise<Uint8Array>) => {
    const signed = await signApp(wallet, ixs, changes, open).catch((e) => { if (e instanceof Changed) setChanges(e.now); throw e; });
    unlock(); tell();
    const signature = await deliver(signed, wallet.address);
    if (!signature) throw new Error("It was sent, but Talon lost the receipt. Check your activity.");
    setSent(true); answer({ signature }); void outcome(signature, signed, wallet.address);
  };
  const symbol = (mint: string) => KNOWN[mint]?.symbol ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`;
  const sign = (v: bigint, decimals: number, s: string) => `${v > 0n ? "+" : "−"}${formatUnits(v < 0n ? -v : v, decimals)} ${s}`;
  const sol = BigInt(changes.sol), rows = [...(sol !== 0n ? [sign(sol, 9, "SOL")] : []), ...changes.tokens.map((t) => sign(BigInt(t.change), t.decimals, symbol(t.mint)))];
  return (<>
    <section aria-label="What Solana says will happen" className="rounded-[24px] border border-raised p-5">
      <p className="flex items-center gap-2 font-medium"><Icon n="check" s={18} />Solana checked it. Nothing has moved yet.</p>
      <dl className="mt-3 flex justify-between gap-4"><dt className="text-mute">Your wallet</dt><dd className="text-right">{rows.length ? rows.map((r) => <span key={r} className="block">{r}</span>) : "No change"}</dd></dl>
      <p className="mt-3 text-sm text-mute">Includes the {formatUnits(NETWORK_FEE, 9)} SOL network fee. Solana holds your SOL and tokens to this. If it turned out more than 5% worse, nothing would happen.</p>
      {changes.strangers.length > 0 && <p className="mt-2 text-sm text-mute">Your signature also goes to another program ({changes.strangers.map(short).join(", ")}). Talon can&apos;t see what that does with things you keep in other apps.</p>}
    </section>
    {changes.allows.map((a) => <Notice key={`${a.mint}/${a.to}`}>{`It lets ${short(a.to)} spend ${BigInt(a.amount) >= NO_LIMIT ? "any amount" : `up to ${formatUnits(BigInt(a.amount), a.decimals)}`} of your ${symbol(a.mint)} later, without asking you.`}</Notice>)}
    {changes.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
    <Sign wallet={wallet} label="Approve" doing="Sending…" act={approve} back={no} />
  </>);
}
