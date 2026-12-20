"use client";
export function FilePick({ label = "Backup file", onText, name }: { label?: string; onText: (text: string, name: string) => void; name: string }) {
  return <label className="block text-sm text-mute">{label}<span className="mt-2 flex items-center justify-between rounded-2xl border border-[#63636e]/60 bg-ink/40 px-4 py-4 text-[15px] text-bone outline-silver focus-within:outline"><span className="truncate">{name || `Choose your ${label.toLowerCase()}`}</span><span className="text-silver">Browse</span>
    <input type="file" accept=".json,application/json" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onText(f.size < 10_000 ? await f.text() : "", f.name); }} /></span></label>;
}
export function saveFile(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
