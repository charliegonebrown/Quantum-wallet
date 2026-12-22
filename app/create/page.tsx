"use client";
/**
 * Setting up: a password, then the backup file (saved and tested), then
 * installing Talon. With a wallet already here, this is only for adding
 * another; Settings has the rest.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Install } from "@/components/install";
import { BackupPanel, NewPassword, OpenBackup, paint } from "@/components/security";
import { Btn, Screen } from "@/components/ui";
import { isApple, isInstalled } from "@/lib/device";
import { addWallet, createVault, type Stored } from "@/lib/vault";
import { useStored } from "@/lib/wallet";

const Heading = ({ children }: { children: React.ReactNode }) => <h2 className="text-balance font-display text-3xl font-semibold leading-tight">{children}</h2>;
const Steps = ({ at }: { at: number }) => <span role="img" aria-label={`Step ${at} of 3`} className="flex gap-1.5">{[1, 2, 3].map((i) => <span key={i} className={`h-2 w-2 rounded-full ${i <= at ? "bg-bone" : "bg-raised"}`} />)}</span>;

export default function Page() {
  const wallet = useStored(); const router = useRouter();
  const [mode, setMode] = useState<"create" | "restore" | "setup" | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search), has = !!localStorage.getItem("quantum-wallet/v1");
    const next = q.has("setup") && has ? "setup" : q.has("restore") ? "restore" : q.has("add") || !has ? "create" : null;
    // A wallet is here and nothing is being added: its settings are elsewhere.
    if (next === null) router.replace("/settings"); else setMode(next);
  }, [router]);
  /** A new or restored wallet, beside any there are. Then the rest of setting up. */
  const save = (w: Stored) => { addWallet(w); history.replaceState(null, "", "/create?setup"); setMode("setup"); scrollTo(0, 0); };
  if (wallet === undefined || mode === null) return null;
  if (mode === "setup" && wallet) return wallet.backedUp ? <InstallStep /> : (
    <Screen title="Back up" back="/" side={<Steps at={2} />}><BackupPanel wallet={wallet} /><div className="mt-3"><Btn kind="ghost" href="/" replace>Do this later</Btn></div></Screen>
  );
  if (mode === "restore") return (
    <Screen title="Restore" back="/">
      <Heading>Restore your wallet</Heading>
      <p className="mb-7 mt-3 text-silver">Choose the backup file, and enter the password you made it with.</p>
      <OpenBackup label="Restore wallet" onOpen={save} />
      <div className="mt-2"><Btn kind="ghost" onClick={() => setMode("create")}>Create a new wallet instead</Btn></div>
    </Screen>
  );
  return (
    <Screen title="New wallet" back="/" side={<Steps at={1} />}>
      <Heading>Choose a password</Heading>
      <p className="mb-7 mt-3 text-silver">It locks your key on this device. Nobody can reset it, so pick one you&apos;ll remember, and don&apos;t reuse it.</p>
      <NewPassword label="Create wallet" busy="Creating your key…" act={async (pw) => { await paint(); save({ ...(await createVault(pw)), backedUp: false }); }} />
      <div className="mt-2"><Btn kind="ghost" onClick={() => setMode("restore")}>I have a backup file</Btn></div>
    </Screen>
  );
}

/** The last step. An iPhone needs it most: Safari clears what a tab has stored after a week without a visit. */
function InstallStep() {
  const [place, setPlace] = useState<"installed" | "apple" | "other" | null>(null);
  useEffect(() => setPlace(isInstalled() ? "installed" : isApple() ? "apple" : "other"), []);
  if (place === null) return null;
  return (
    <Screen title={place === "installed" ? "Ready" : "Install"} back="/" side={<Steps at={3} />} foot={<><Btn href="/" replace>Go to wallet</Btn>{place !== "installed" && <p className="py-1 text-center text-sm text-mute">You can install later from Settings.</p>}</>}>
      <Heading>{place === "installed" ? "You're all set" : "Install Talon"}</Heading>
      <p className="mb-6 mt-3 text-silver">{place === "installed" ? "Your backup works, and Talon is installed." : place === "apple" ? "Safari clears a site's data after about a week without a visit, your key with it. The installed app keeps it, but starts empty: you restore your wallet there with the file you just saved." : "Installed, Talon opens from your home screen like any app. If you ever clear your browsing data, restore your wallet with the file you just saved."}</p>
      {place !== "installed" && <Install />}
    </Screen>
  );
}
