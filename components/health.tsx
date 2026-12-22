"use client";
import { useCallback, useRef } from "react";
import { Notice } from "@/components/ui";
import { useLive } from "@/lib/wallet";

type Health = { stopped: boolean; disagree: boolean };
/**
 * Nothing, on a normal day. One line when Solana has stopped, or when data
 * providers keep disagreeing about this wallet (twice in a row, not once:
 * they can differ for a moment honestly).
 */
export function HealthNotice({ address }: { address?: string }) {
  const strikes = useRef(0);
  const load = useCallback(async () => {
    const response = await fetch(`/api/health${address ? `?address=${address}` : ""}`);
    const h = (await response.json()) as Health;
    strikes.current = h.disagree ? strikes.current + 1 : 0;
    return h;
  }, [address]);
  const { value } = useLive<Health>(load, 30);
  const text = value?.stopped ? "Solana isn't confirming anything right now. Your funds are safe. Sending works again once it's back."
    : value?.disagree && strikes.current >= 2 ? "Solana's data providers disagree about this wallet right now. Wait a few minutes before you send, or rely on a payment that just arrived." : "";
  return text ? <div className="my-3"><Notice>{text}</Notice></div> : null;
}
