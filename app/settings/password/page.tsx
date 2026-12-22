"use client";
import { useState } from "react";
import { Gate } from "@/components/gate";
import { NewPassword, paint } from "@/components/security";
import { Btn, Field, Icon, Screen } from "@/components/ui";
import { changePassword, type Stored } from "@/lib/vault";
export default function Page() { return <Gate>{(wallet) => <Password wallet={wallet} />}</Gate>; }
function Password({ wallet }: { wallet: Stored }) {
  const [old, setOld] = useState(""); const [done, setDone] = useState(false);
  if (done) return (
    <Screen title="Change password" back="/settings" foot={<Btn href="/settings/backup" replace>Save a new backup</Btn>}>
      <p role="status" className="flex items-center gap-3 font-display text-2xl font-semibold"><Icon n="check" s={26} />Password changed</p>
      <p className="mt-3 text-silver">Your old backup file still opens with your old password. Save a new one that goes with the new password, then delete the old file.</p>
    </Screen>
  );
  return (
    <Screen title="Change password" back="/settings">
      <p className="mb-6 text-silver">Your key and address stay the same. Only the lock on them changes{wallet.name ? `, for ${wallet.name}` : ""}.</p>
      <NewPassword label="Change password" busy="Changing…" act={async (next) => { if (!old) throw new Error("Enter your current password first."); await paint(); await changePassword(wallet, old, next); setDone(true); }}>
        <Field label="Current password" type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} />
      </NewPassword>
    </Screen>
  );
}
