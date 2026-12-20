"use client";
import { useEffect, useRef, useState } from "react";
import { Btn, Icon } from "@/components/ui";
import { isAddress } from "@/lib/account";

export type Scanned = { address: string; amount?: string; mint?: string };

/** An address on its own, or a Solana Pay link. Null for anything else. */
export function readCode(text: string): Scanned | null {
  if (isAddress(text.trim())) return { address: text.trim() };
  const match = /^solana:([1-9A-HJ-NP-Za-km-z]{32,44})(?:\?(.*))?$/.exec(text.trim());
  if (!match || !isAddress(match[1])) return null;
  const query = new URLSearchParams(match[2]);
  const amount = query.get("amount") ?? undefined, mint = query.get("spl-token") ?? undefined;
  return { address: match[1], ...(amount && /^\d+(\.\d+)?$/.test(amount) && { amount }), ...(mint && isAddress(mint) && { mint }) };
}

export function Scanner({ onScan, onClose }: { onScan: (found: Scanned) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null); const [note, setNote] = useState("Point your camera at a Solana QR code");
  const found = useRef(onScan); found.current = onScan;
  useEffect(() => {
    let stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout>, stopped = false;
    (async () => {
      try {
        const [{ default: jsQR }, camera] = await Promise.all([import("@/lib/jsqr/jsQR"), navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })]);
        stream = camera;
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const view = video.current!; view.srcObject = stream; await view.play();
        const canvas = document.createElement("canvas"), paint = canvas.getContext("2d", { willReadFrequently: true })!;
        const look = () => {
          if (stopped) return;
          const scale = Math.min(1, 640 / (view.videoWidth || 640));
          canvas.width = Math.round(view.videoWidth * scale); canvas.height = Math.round(view.videoHeight * scale);
          if (canvas.width && canvas.height) {
            paint.drawImage(view, 0, 0, canvas.width, canvas.height);
            const code = jsQR(paint.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
            const read = code && readCode(code.data);
            if (read) { stopped = true; navigator.vibrate?.(40); return found.current(read); }
            if (code?.data) setNote("That code isn't a Solana address");
          }
          timer = setTimeout(look, 150);
        };
        look();
      } catch (e) {
        setNote((e as Error).name === "NotAllowedError" ? "Camera access is off. Allow it in your browser's site settings, or paste the address." : "The camera couldn't start. Paste the address instead.");
      }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div role="dialog" aria-label="Scan a QR code" className="fixed inset-0 z-20 flex flex-col bg-ink px-5 pb-8 pt-5">
      <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full bg-panel"><Icon n="back" /></button>
      <div className="mx-auto mt-6 aspect-square w-full max-w-[390px] overflow-hidden rounded-[32px] bg-panel"><video ref={video} muted playsInline className="h-full w-full object-cover" /></div>
      <p role="status" className="mt-6 flex-1 text-center text-mute">{note}</p>
      <Btn kind="ghost" onClick={onClose}>Enter the address instead</Btn>
    </div>
  );
}
