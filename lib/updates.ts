"use client";
/** For the wallet that controls Talon's programs: what waits for its approval. */
import { useCallback } from "react";
import { recall } from "./cache";
import { controllersOfPrograms, uploadsFor, type Upload } from "./chain";
import { PROGRAM_NAMES, type ProgramName } from "./programs";
import { useLive } from "./wallet";

/** The programs a wallet controls, and what was uploaded for it. For almost everyone, nothing. */
export type Updates = { mine: ProgramName[]; uploads: Upload[] };
const key = (address: string) => `updates/${address}`;
/** Whether this wallet controlled any when it was last asked about. */
export const controlled = (address: string) => !!recall<Updates>(key(address))?.value.mine.length;

/** `ask` false: says nothing, and asks nobody. */
export function useUpdates(address: string, ask = true) {
  const load = useCallback(async (): Promise<Updates> => {
    const controllers = await controllersOfPrograms(), mine = PROGRAM_NAMES.filter((name) => controllers[name] === address);
    return { mine, uploads: mine.length ? await uploadsFor(address) : [] };
  }, [address]);
  return useLive<Updates>(ask ? load : null, 120, key(address));
}
/** The uploads this wallet can put live: versions that Talon expects, of programs that it controls. */
export const ready = ({ mine, uploads }: Updates) => uploads.filter((u) => u.program && mine.includes(u.program)) as (Upload & { program: ProgramName })[];
