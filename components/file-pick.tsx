"use client";
/** Choosing a file, and handing one over: Talon's backup and recovery files. */
import { Icon } from "@/components/ui";

// Any file can be chosen: some phones don't know what a .json is, and would grey a good backup out.
export function FilePick({ label = "Backup file", onText, name }: { label?: string; onText: (text: string, name: string) => void; name: string }) {
  return (
    <label className="block text-sm text-mute">{label}
      <span className="mt-2 flex h-14 items-center justify-between gap-3 rounded-2xl border border-raised bg-ink px-4 text-base text-bone outline-silver focus-within:outline"><span className="truncate">{name || `Choose your ${label.toLowerCase()}`}</span><span className="text-mute"><Icon n={name ? "check" : "download"} /></span></span>
      <input type="file" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onText(f.size < 10_000 ? await f.text() : "", f.name); }} />
    </label>
  );
}
export function saveFile(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
// Phones share text files, not .json ones. What is inside is the same, and opens the same.
const asText = (text: string, name: string) => [new File([text], name.replace(/\.json$/, ".txt"), { type: "text/plain" })];
export function canShareFiles() {
  try { return navigator.canShare?.({ files: asText("{}", "talon.json") }) ?? false; } catch { return false; }
}
/** Opens the phone's share menu: Files, Drive, email. True once it went somewhere. */
export async function shareFile(text: string, name: string) {
  try { await navigator.share({ files: asText(text, name) }); return true; } catch { return false; }
}
