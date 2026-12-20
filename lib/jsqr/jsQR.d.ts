/** https://github.com/cozmo/jsQR, 1.4.0, unchanged (Apache-2.0, see LICENSE). */
export default function jsQR(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst" }
): { data: string } | null;
