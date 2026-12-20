import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Nav } from "@/components/ui";
export const metadata: Metadata = { title: "Quantum Wallet", description: "A Solana wallet secured by a post-quantum key. Devnet, unaudited." };
// Each page load carries its own script nonce (proxy.ts), so none is prebuilt.
export const dynamic = "force-dynamic";
export const viewport: Viewport = { themeColor: "#0e0e10" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en"><body>
      <div className="mx-auto min-h-screen max-w-[430px] pb-32">{children}</div>
      <Nav />
    </body></html>
  );
}
