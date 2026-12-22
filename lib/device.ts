"use client";
/** Where Talon is running: it decides how safe the key is there, and how to install. */
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
export const isPhone = () => /iphone|ipad|android/i.test(navigator.userAgent) || isApple();
/** iPhone, or iPad (which calls itself a Mac). */
export const isApple = () => /iphone|ipad/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isAndroid = () => /android/i.test(navigator.userAgent);
/** Safari itself: the iPhone's other browsers add their own name. */
export const isSafari = () => isApple() && /version\//i.test(navigator.userAgent) && !/crios|fxios|edgios|opt\/|opios|gsa\/|duckduckgo/i.test(navigator.userAgent) && !isInApp();
/**
 * Inside another app's own browser (Telegram, X, Instagram…). It keeps its
 * storage apart from the real browser's, and can lose it, and a key with it.
 */
export function isInApp() {
  const agent = navigator.userAgent;
  if (isInstalled()) return false;
  if (/FBAN|FBAV|Instagram|Twitter|Telegram|MicroMessenger|Snapchat|TikTok|musical_ly|Line\/|; wv\)/i.test(agent)) return true;
  return /iphone|ipad/i.test(agent) && !/safari\//i.test(agent);
}
/** What the phone calls checking it's you. */
export const biometric = () => (isApple() ? "Face ID or Touch ID" : "fingerprint");
