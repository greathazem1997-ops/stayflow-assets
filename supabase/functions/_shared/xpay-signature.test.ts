import { verifyXPaySignature } from "./xpay-signature.ts";

async function makeSignature(rawBody: string, timestamp: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + rawBody),
  ));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

Deno.test("accepts valid raw-body HMAC within replay window", async () => {
  const raw = '{"id":"evt_test_1","type":"checkout.session.completed"}';
  const secret = "whsec_test_only";
  const now = 1_790_000_000_000;
  const timestamp = Math.floor(now / 1000);
  const signature = await makeSignature(raw, timestamp, secret);
  const ok = await verifyXPaySignature(raw, `t=${timestamp},v1=${signature}`, secret, now);
  if (!ok) throw new Error("Expected valid signature to pass");
});

Deno.test("rejects a modified raw body", async () => {
  const raw = '{"id":"evt_test_2"}';
  const secret = "whsec_test_only";
  const now = 1_790_000_000_000;
  const timestamp = Math.floor(now / 1000);
  const signature = await makeSignature(raw, timestamp, secret);
  const ok = await verifyXPaySignature(raw + " ", `t=${timestamp},v1=${signature}`, secret, now);
  if (ok) throw new Error("Modified raw body must fail signature verification");
});

Deno.test("rejects timestamps outside five-minute replay window", async () => {
  const raw = '{"id":"evt_test_3"}';
  const secret = "whsec_test_only";
  const now = 1_790_000_000_000;
  const oldTimestamp = Math.floor(now / 1000) - 301;
  const signature = await makeSignature(raw, oldTimestamp, secret);
  const ok = await verifyXPaySignature(raw, `t=${oldTimestamp},v1=${signature}`, secret, now);
  if (ok) throw new Error("Stale webhook must fail");
});

Deno.test("rejects malformed and missing signature fields", async () => {
  const ok = await verifyXPaySignature("{}", "t=not-a-time,v1=xyz", "whsec_test_only", 1_790_000_000_000);
  if (ok) throw new Error("Malformed signature must fail");
});
