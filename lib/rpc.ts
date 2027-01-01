import { NETWORK } from "./network";

/**
 * Where Talon reads Solana from: Solana's own devnet node. A build can name
 * another, as the tests do for a private copy of Solana on their own machine.
 */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || NETWORK.rpc;
