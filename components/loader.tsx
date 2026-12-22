import { DotMark } from "@/components/mark";

/**
 * The loading screen: the falcon, blinking, and what Talon is busy with.
 * `over` covers the screen while something on it is being done. Without it,
 * it stands in for a screen that is still on its way. Either shows only once
 * the wait is long enough to notice.
 */
export function LoadingScreen({ label, over }: { label?: string; over?: boolean }) {
  return (
    <div role="status" aria-label={label ?? "Loading"} className={`late grid place-content-center justify-items-center gap-8 px-8 text-center ${over ? "fixed inset-0 z-50 bg-ink" : "flex-1"}`}>
      <DotMark size={148} blinks />
      {label && <p className="text-lg font-medium text-silver">{label}</p>}
    </div>
  );
}
