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

export function formatUnits(units: bigint, decimals: number): string {
  const digits = units.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+$)/g, " ");
  const part = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return decimals && part ? `${whole}.${part}` : whole;
}
