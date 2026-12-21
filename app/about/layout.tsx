import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Talon: a Solana wallet a quantum computer can't open",
  description: "Talon is a Solana wallet held by a Falcon-512 key, the post-quantum signature NIST chose. Public beta on devnet.",
};
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
