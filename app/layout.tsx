import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { ServiceWorker } from "@/components/install";
import { Shell } from "@/components/shell";
export const metadata: Metadata = {
  metadataBase: new URL("https://quantum-wallet-green.vercel.app"),
  title: "Talon Wallet",
  description: "A Solana wallet secured by a post-quantum key.",
  applicationName: "Talon",
  appleWebApp: { capable: true, title: "Talon", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};
// Each page load carries its own script nonce (proxy.ts), so none is prebuilt.
export const dynamic = "force-dynamic";
export const viewport: Viewport = { themeColor: "#0e0e10", colorScheme: "dark", viewportFit: "cover", interactiveWidget: "resizes-content" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en"><body>
      <Shell>{children}</Shell>
      <ServiceWorker />
    </body></html>
  );
}
