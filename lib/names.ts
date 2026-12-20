/** `.sol` names, looked up by our server. */
export const isSolName = (text: string) => /^[a-z0-9_-]{1,63}\.sol$/i.test(text.trim());
export async function resolveName(name: string): Promise<string> {
  const response = await fetch(`/api/name?n=${encodeURIComponent(name)}`);
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.address !== "string") throw new Error(body.error ?? "Couldn't look the name up.");
  return body.address;
}
