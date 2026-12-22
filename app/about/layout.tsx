import type { Metadata } from "next";
const title = "Talon: a Solana wallet a quantum computer can't open";
const description = "Talon is a Solana wallet held by a Falcon-512 key, a post-quantum signature chosen by NIST. Public beta on devnet.";
// The picture of the root's own, named again: what a page says about sharing replaces all of it.
const images = [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Talon: a wallet a quantum computer can't open" }];
export const metadata: Metadata = { title, description, openGraph: { title, description, url: "/about", siteName: "Talon", type: "website", images }, twitter: { card: "summary_large_image", title, description, images } };
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
