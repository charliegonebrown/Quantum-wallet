import { NETWORK } from "./network";

/**
 * The logos of the coins Talon knows, as their owners publish them, whole and
 * unaltered, which is what both ask: solana.com/brand and circle.com/pressroom.
 * Found by address, never by name: anyone can make a token and call it USDC.
 */
export const LOGOS: Record<string, string> = {
  SOL: "/coins/sol.svg",
  [NETWORK.usdc]: "/coins/usdc.svg",
};
