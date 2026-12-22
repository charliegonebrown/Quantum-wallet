"use client";
/** Going back the way people expect: to the step or the screen they came from. */
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

/** The screens opened in this tab, so Back knows whether there is one to return to. */
const TRAIL = "talon/trail";
const read = (): string[] => { try { const t = JSON.parse(sessionStorage.getItem(TRAIL) ?? "[]"); return Array.isArray(t) ? t : []; } catch { return []; } };

/** Keeps the trail. Once, in the root layout. */
export function Trail() {
  const path = usePathname();
  useEffect(() => {
    const trail = read();
    if (trail.at(-1) === path) return;
    if (trail.at(-2) === path) trail.pop(); else trail.push(path);
    sessionStorage.setItem(TRAIL, JSON.stringify(trail.slice(-30)));
  }, [path]);
  return null;
}

/** Back to the last screen, or to `parent` for someone who opened this one directly. */
export function useBack(parent: string) {
  const router = useRouter();
  return useCallback(() => { if (read().length > 1) router.back(); else router.replace(parent); }, [router, parent]);
}

/**
 * Steps within one screen, such as a form and its review. Each is a place in
 * the phone's own history, so its back button or gesture goes back one step
 * and what was typed is still there.
 */
export function useSteps<T extends string>(first: T) {
  const [step, setStep] = useState<T>(first);
  useEffect(() => {
    const moved = (e: PopStateEvent) => setStep((e.state?.talon as T | undefined) ?? first);
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, [first]);
  /** `instead` takes the place of this step, for one that can't be returned to. */
  const go = useCallback((next: T, instead = false) => {
    if (sessionStorage.getItem("hunt")?.includes("nohist")) { setStep(next); return; }
    const state = window.history.state ?? {};
    window.history[instead ? "replaceState" : "pushState"]({ ...state, talon: next, talonDeep: (state.talonDeep ?? 0) + (instead ? 0 : 1) }, "");
    setStep(next);
    scrollTo(0, 0);
  }, []);
  const back = useCallback(() => { if (sessionStorage.getItem("hunt")?.includes("nohist")) setStep(first); else window.history.back(); }, [first]);
  /** Straight back to the first step, however many there were on the way. */
  const home = useCallback(() => { const deep = window.history.state?.talonDeep ?? 0; if (deep) window.history.go(-deep); else go(first, true); }, [first, go]);
  return { step, go, back, home };
}
