"use client";
/**
 * Talon's Android app, passing on what a site or another app on the same phone
 * asks (android/src/main/java). The browser makes a line between the app and
 * this page, once it has checked that this site vouches for the app
 * (public/.well-known/assetlinks.json). The line comes with a message whose
 * origin says so, in the browser's own words. No page and no other app can
 * have that origin.
 */
import { fromBase58, toBase64 } from "./encoding";

let line: MessagePort | null = null;
let hear: ((message: any) => void) | null = null;

const say = (message: object) => line?.postMessage(JSON.stringify(message));
/** That origin is android-app://, then the name of the site that vouches for the app. Older browsers add the app's own name. */
const isTalonsApp = (e: MessageEvent) => [`android-app://${location.hostname}`, `android-app://${location.hostname}/io.github.charliegonebrown.talon`].includes(e.origin) && !e.source && e.ports.length === 1;

// From the start, as the app may knock while Talon is still locked. It knocks until it hears "ready".
if (typeof window !== "undefined") addEventListener("message", (e) => {
  if (!isTalonsApp(e)) return;
  line = e.ports[0];
  line.onmessage = (m) => {
    let message: any = null;
    try { message = JSON.parse(m.data); } catch { return; }
    hear?.(message);
  };
  if (hear) say({ talon: "ready" });
});

// Someone who goes to another app and doesn't come back means no, and the app needs to know.
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => say({ talon: document.hidden ? "away" : "here" }));

/** Hears what the app passes on, from now until the function it gives is called. Asks for it again each time. */
export function hearPhone(heard: (message: any) => void): () => void {
  hear = heard;
  say({ talon: "ready" });
  return () => { if (hear === heard) hear = null; };
}

/** The answer to one question, with the address and the signature as bytes too: that is how sites get them on a phone. */
export const tellPhone = (id: string, body: { address?: string; signature?: string; error?: string }) =>
  say({ talon: "answer", id, ...body, ...(body.address && { key: toBase64(fromBase58(body.address)) }), ...(body.signature && { bytes: toBase64(fromBase58(body.signature)) }) });

/** Back to the site: the app closes this page. Without a line to it, the page closes itself. */
export const leavePhone = () => { say({ talon: "leave" }); setTimeout(() => window.close(), 700); };
