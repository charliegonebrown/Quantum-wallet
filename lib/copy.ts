"use client";
/**
 * Copies text, in every browser Talon may open in. The clipboard API is
 * missing or refused in some: in-app browsers (Telegram, WhatsApp, X),
 * older Android ones, and pages not served securely. There, copying from a
 * hidden field still works. Says whether it worked, so the page can offer
 * another way when it didn't.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    Object.assign(field.style, { position: "fixed", top: "0", left: "0", opacity: "0", fontSize: "16px" });
    document.body.append(field);
    field.focus();
    field.select();
    field.setSelectionRange(0, text.length);
    const done = document.execCommand("copy");
    field.remove();
    return done;
  } catch {
    return false;
  }
}
