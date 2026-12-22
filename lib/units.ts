/** Amounts as people write them, and as the chain counts them. Never through a float. */

/** Null if it isn't an amount with at most `decimals` decimals. */
export function parseUnits(text: string, decimals: number): bigint | null {
  const value = text.trim();
  // "1,500" is fifteen hundred to some and one and a half to others.
  if (/,\d{3}$/.test(value)) return null;
  const match = /^(\d{0,12})(?:[.,](\d*))?$/.exec(value);
  if (!match || !(match[1] || match[2]) || (match[2] ?? "").length > decimals) return null;
  const units = BigInt(match[1] || 0) * 10n ** BigInt(decimals) + BigInt((match[2] ?? "").padEnd(decimals, "0") || 0);
  return units < 2n ** 64n ? units : null;
}

/** Whole and decimals, without trailing zeros. */
function parts(units: bigint, decimals: number): [string, string] {
  const digits = units.toString().padStart(decimals + 1, "0"), at = digits.length - decimals;
  return [digits.slice(0, at), digits.slice(at).replace(/0+$/, "")];
}
const group = (whole: string) => whole.replace(/\B(?=(\d{3})+$)/g, ",");

/** Every decimal there is. */
export function formatUnits(units: bigint, decimals: number): string {
  const [whole, part] = parts(units, decimals);
  return part ? `${group(whole)}.${part}` : group(whole);
}
/** For a field someone can edit: the same, without separators, so it reads back as typed. */
export function plainUnits(units: bigint, decimals: number): string {
  const [whole, part] = parts(units, decimals);
  return part ? `${whole}.${part}` : whole;
}
/** For lists: at most `most` decimals, cut and never rounded up, so it can't show more than there is. */
export function brief(units: bigint, decimals: number, most = 4): string {
  const [whole, part] = parts(units, decimals), cut = part.slice(0, most).replace(/0+$/, "");
  if (units > 0n && whole === "0" && !cut) return `<0.${"0".repeat(most - 1)}1`;
  return cut ? `${group(whole)}.${cut}` : group(whole);
}
