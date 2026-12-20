/** base64 and base58, for the browser and the server. */
export const toBase64 = (bytes: Uint8Array) => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};

/** Throws unless `text` is base64 of exactly `length` bytes. */
export function fromBase64(text: unknown, length: number): Uint8Array<ArrayBuffer> {
  if (typeof text !== "string" || text.length > 4 * Math.ceil(length / 3)) throw new Error("Bad encoding");
  const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  if (bytes.length !== length) throw new Error("Bad length");
  return bytes;
}
