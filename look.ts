import { Connection, PublicKey } from "@solana/web3.js";
import { FALCON512, PROGRAM_ID } from "./lib/account";
import { controllersOfPrograms, livePrograms, uploadsFor, findVaults } from "./lib/chain";
import { fetchVectorAccount } from "./lib/vector/index";
const connection = new Connection("https://api.devnet.solana.com", "confirmed"), owner = process.argv[2];
const sol = async (a: string) => Number(await connection.getBalance(new PublicKey(a))) / 1e9;
for (const [who, a] of Object.entries({ payer: "7YK6p2FDr4TBueKxxa6HaknNv9FH8GGkzasJtYXaHZ7i", test: "GcqGTz9jdoRFNXB43EhBMHhkorKpxLR5RxfnCFz6mXom", relayer: "Evqa3uu6oVd7rRhyxzM1qBmuS1K8NLg92yhPBqwRJxGL", owner })) console.log("LOOK", who, a, await sol(a), "SOL");
const info = await connection.getAccountInfo(new PublicKey(owner));
console.log("LOOK wallet account:", info ? `${info.data.length} bytes, owned by ${info.owner.toBase58() === PROGRAM_ID.toBase58() ? "Vector" : info.owner.toBase58()}` : "not there");
if (info) { const account = await fetchVectorAccount(connection, new PublicKey(owner)); console.log("LOOK signatures checked by:", account.verifier.equals(FALCON512) ? "the Falcon verifier" : account.verifier.toBase58()); }
console.log("LOOK programs controlled by:", JSON.stringify(await controllersOfPrograms()));
console.log("LOOK live as expected:", JSON.stringify(await livePrograms()));
console.log("LOOK uploads for the wallet:", JSON.stringify(await uploadsFor(owner)));
console.log("LOOK vaults:", (await findVaults(owner)).map((v) => `${v.address} ${v.balance / 1e9} SOL, takes tokens: ${v.takesTokens}, waiting: ${!!v.waiting}, tokens ${v.tokens.length}`).join("; ") || "none");
process.exit(0);
