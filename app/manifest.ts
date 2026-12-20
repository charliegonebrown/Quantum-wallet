import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Quantum Wallet",
    short_name: "Quantum",
    description: "A Solana wallet secured by a post-quantum key. Devnet, unaudited.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0b0a",
    theme_color: "#0b0b0a",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
