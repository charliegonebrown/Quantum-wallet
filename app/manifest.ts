import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Talon Wallet",
    short_name: "Talon",
    description: "A Solana wallet secured by a post-quantum key.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0e0e10",
    theme_color: "#0e0e10",
    categories: ["finance"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      // Android cuts this one to its own shape, so it runs to the edges.
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Send", url: "/send" },
      { name: "Receive", url: "/receive" },
      { name: "Scan a code", url: "/send?scan" },
    ],
  };
}
