/** What a council was asked, in words, for what GitHub prints. */
import type { Change } from "../lib/council";

export function said(change: Change | null): string {
  switch (change?.kind) {
    case "update": return `the new ${change.program} program, from ${change.upload}`;
    case "discard": return `deleting the upload ${change.upload}`;
    case "take": return `taking ${change.programs.join(", ")} over from ${change.from}`;
    case "replace": return `${change.next} in the place of ${change.old}${change.votes ? "" : ", without a vote"}`;
  }
  return "something that Talon doesn't know, or doesn't expect";
}
export const when = (seconds: number) => new Date(seconds * 1000).toISOString().replace("T", " ").slice(0, 16);
export const span = (seconds: number) => (seconds % 86_400 ? `${seconds} seconds` : `${seconds / 86_400} day${seconds === 86_400 ? "" : "s"}`);
