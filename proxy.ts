import { NextResponse, type NextRequest } from "next/server";
import { RPC_URL } from "@/lib/rpc";

/**
 * Only scripts of this site, and those this server wrote into this very page,
 * may run: each response has a fresh nonce. Injected code can't run, and has
 * nowhere to send a key. No script of another site can be added either, not
 * even by a script that is allowed here. ('strict-dynamic' would let one. The
 * site's host adds a loader for a toolbar of its own to the code, and this is
 * what keeps that toolbar out of a wallet.)
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const development = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self' ${new URL(RPC_URL).origin}`,
    "worker-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = { matcher: ["/((?!api|_next/static|favicon.ico).*)"] };
