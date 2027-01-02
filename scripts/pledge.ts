/** The word of a Talon wallet that it will approve updates. Its key never leaves its phone, so this is how a script knows that it works. */
import { PublicKey } from "@solana/web3.js";
import { FALCON512 } from "../lib/account";
import { checkMessage } from "../lib/message";
import { fetchVectorAccount } from "../lib/vector/index";
import { connection, retry } from "./payer";

/** What the message has to start with. It is signed in Talon: Settings, Signed messages. */
export const PLEDGE = "I will approve updates to Talon";
/** As typed on a phone: capitals and spaces don't matter. */
const plain = (words: string) => words.toLowerCase().replace(/\s+/g, " ").trim();

/** The address of the wallet that signed it, if it is turned on and checked by the Falcon verifier. Throws otherwise, as it does for a wrong signature. */
export async function pledgedBy(proof: string): Promise<string> {
  const { address, message } = checkMessage(proof);
  if (!plain(message).startsWith(plain(PLEDGE))) throw new Error(`The proof must say: ${PLEDGE}`);
  const account = await retry(() => fetchVectorAccount(connection, new PublicKey(address)));
  if (!account.verifier.equals(FALCON512)) throw new Error("That isn't a Falcon wallet");
  return address;
}
