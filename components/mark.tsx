/**
 * Talon's mark: a falcon's stare. The brow and beak are also a T, and the
 * brow a pair of raised wings. Original artwork, on a 100-unit square.
 */
export const BROW = "M50 32C63 28 82 20.5 97 9C97.5 27.5 88 38.8 74 43.2L65.5 46C62 47.2 60.6 49.4 60.3 53C60.8 69 56.5 79 50 89C43.5 79 39.2 69 39.7 53C39.4 49.4 38 47.2 34.5 46L26 43.2C12 38.8 2.5 27.5 3 9C18 20.5 37 28 50 32Z";
/** The eye on the right. The other is its mirror image. */
const EYE = "M65.05 55.06L84.92 48.22A12.2 12.2 0 1 1 65.05 55.06Z";
export const EYES = `${EYE}M34.95 55.06L15.08 48.22A12.2 12.2 0 1 0 34.95 55.06Z`;

/** Takes the text colour. */
export function Mark({ size = 28, className }: { size?: number; className?: string }) {
  return <svg width={size} height={size} viewBox="0 0 100 100" fill="currentColor" aria-hidden className={className}><path d={BROW} /><path d={EYES} /></svg>;
}

/**
 * The same for large sizes, built from dots on a triangular lattice that thin
 * out down the beak: lattices are the maths behind the Falcon-512 key. Each
 * entry is a dot width, and where the dots of that width are.
 */
const LATTICE: [string, string][] = [
  ["3","M3.5 11h.01M96.5 11h.01M5 13.6h.01m2.99 0h.01M92 13.6h.01m2.99 0h.01M3.5 16.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M87.5 16.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M5 18.8h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M83 18.8h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M6.5 21.4h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M78.5 21.4h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M8 24h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M74 24h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M6.5 26.6h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M66.5 26.6h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M8 29.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M59 29.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M9.5 31.8h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M14 34.4h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["2.75","M15.5 37h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M20 39.6h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["2.5","M24.5 42.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M32 44.8h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M39.5 47.4h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M41 50h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["2.25","M39.5 52.6h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M41 55.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["2","M39.5 57.8h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M41 60.4h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M42.5 63h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["1.75","M41 65.6h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M42.5 68.2h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M44 70.8h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["1.5","M42.5 73.4h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M44 75.9h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01M45.5 78.5h.01m2.99 0h.01m2.99 0h.01m2.99 0h.01"],
  ["1.25","M47 81.1h.01m2.99 0h.01m2.99 0h.01M48.5 83.7h.01m2.99 0h.01M50 86.3h.01"]];
/**
 * It `blinks` while Talon is busy. Each eye is an element of its own, which a
 * browser can move by itself: the page is often too busy to at those moments.
 */
export function DotMark({ size = 200, blinks }: { size?: number; blinks?: boolean }) {
  const part = (children: React.ReactNode) => <svg width={size} height={size} viewBox="0 0 100 100" fill="currentColor" className="absolute inset-0">{children}</svg>;
  const eye = <span className={`absolute inset-0 ${blinks ? "blink" : ""}`}>{part(<path d={EYE} />)}</span>;
  return (
    <span aria-hidden className="relative block shrink-0" style={{ width: size, height: size }}>
      {part(<g stroke="currentColor" strokeLinecap="round">{LATTICE.map(([width, dots]) => <path key={width} strokeWidth={width} d={dots} />)}</g>)}
      {eye}<span className="absolute inset-0 -scale-x-100">{eye}</span>
    </span>
  );
}
