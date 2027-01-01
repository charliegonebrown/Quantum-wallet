/**
 * Which Solana Talon is on, and everything that comes with it: the node it
 * reads, the programs it trusts, the coin it names. No other file of the app
 * names a network, or an address that only one of them has (tests/network.ts
 * makes sure), so a Talon for mainnet is a second entry here, and can never be
 * half of each. What has to happen before that is in docs/MAINNET.md.
 */
const DEVNET = {
  id: "devnet",
  name: "Devnet",
  /** What wallets and sites call it between themselves. */
  chain: "solana:devnet",
  /** Solana's own node. */
  rpc: "https://api.devnet.solana.com",
  explorer: "?cluster=devnet",
  programs: {
    vector: "4hVmDpL1TDEjoscyehF6CishSAWJAjjhSn8Qwp1nNhxn",
    falcon: "Gix6vAHxfo3KAa1Pym61gEjLkT4PKnJQa1esyAA4G8FE",
    guard: "G8dtfQmV9DgN3edUKEZCuR2z5RZX3i4uNokfFJn9YFrR",
  },
  /** GitHub's key for fees. It paid for an upload, so what the upload held goes back to it. */
  deployer: "7YK6p2FDr4TBueKxxa6HaknNv9FH8GGkzasJtYXaHZ7i",
  /** Circle's USDC. */
  usdc: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
} as const;

export const NETWORK = DEVNET;
