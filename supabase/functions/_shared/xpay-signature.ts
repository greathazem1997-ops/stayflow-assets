export function constantTimeHexEqual(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(a) || !/^[0-9a-f]{64}$/i.test(b)) return false;
  const left = new TextEncoder().encode(a.toLowerCase());
  const right = new TextEncoder().encode(b.toLowerCase());
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

export async function verifyXPaySignature(
  rawBody: string,
  header: string,
  secret: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const parts: Record<string, string> = {};
  for (const item of header.split(",")) {
    const index = item.indexOf("=");
    if (index > 0) parts[item.slice(0, index).trim()] = item.slice(index + 1).trim();
  }
  const timestamp = parts.t;
  const signature = parts.v1;
  const timestampNumber = Number(timestamp);
  if (!timestamp || !Number.isInteger(timestampNumber) ||
      Math.abs(nowMs / 1000 - timestampNumber) > 300 ||
      !signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "." + rawBody),
  ));
  const expected = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  return constantTimeHexEqual(expected, signature);
}
