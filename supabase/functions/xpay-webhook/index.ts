import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const headers = { "Content-Type": "application/json" };
function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}
function safeEqual(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(a) || !/^[0-9a-f]{64}$/i.test(b)) return false;
  const x = new TextEncoder().encode(a.toLowerCase());
  const y = new TextEncoder().encode(b.toLowerCase());
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
async function verifySignature(raw: string, header: string, secret: string): Promise<boolean> {
  const parts: Record<string, string> = {};
  for (const item of header.split(",")) {
    const idx = item.indexOf("=");
    if (idx > 0) parts[item.slice(0, idx).trim()] = item.slice(idx + 1).trim();
  }
  const timestamp = parts.t;
  const signature = parts.v1;
  const ts = Number(timestamp);
  if (!timestamp || !Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > 300 || !signature) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(timestamp + "." + raw),
  ));
  const expected = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  return safeEqual(expected, signature);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  const secret = Deno.env.get("XPAY_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceKey) return json(503, { error: "Webhook is not configured" });

  const raw = await req.text();
  if (raw.length > 256_000) return json(413, { error: "Payload too large" });
  const signature = req.headers.get("XPay-Signature") ?? "";
  try {
    if (!(await verifySignature(raw, signature, secret))) return json(400, { error: "Invalid webhook signature" });
  } catch {
    return json(400, { error: "Signature verification failed" });
  }

  let event: any;
  try { event = JSON.parse(raw); } catch { return json(400, { error: "Invalid JSON" }); }
  if (!event?.id || !event?.type) return json(400, { error: "Missing event identity" });

  const supported = new Set([
    "checkout.session.completed",
    "checkout.session.async_payment_succeeded",
    "checkout.session.async_payment_failed",
    "checkout.session.expired",
  ]);
  if (!supported.has(event.type)) return json(200, { received: true, ignored: true });

  const session = event?.data?.object;
  if (!session?.id) return json(400, { error: "Missing checkout session" });
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: priorEvent } = await admin.from("xpay_webhook_events")
    .select("event_id,processing_status").eq("event_id", String(event.id)).maybeSingle();
  if (priorEvent?.processing_status === "processed" || priorEvent?.processing_status === "ignored") {
    return json(200, { received: true, duplicate: true });
  }
  if (!priorEvent) {
    const { error: eventInsertError } = await admin.from("xpay_webhook_events").insert({
      event_id: String(event.id), event_type: String(event.type), session_id: String(session.id),
      processing_status: "received",
    });
    if (eventInsertError && eventInsertError.code !== "23505") return json(500, { error: "Could not register webhook event" });
  }

  const { data: checkout, error: checkoutError } = await admin.from("xpay_checkout_sessions")
    .select("*").eq("xpay_session_id", String(session.id)).maybeSingle();
  if (checkoutError || !checkout) {
    await admin.from("xpay_webhook_events").update({
      processing_status: "failed", error_message: "Unknown XPay checkout session",
    }).eq("event_id", String(event.id));
    return json(404, { error: "Unknown checkout session" });
  }

  const metadata = session.metadata ?? {};
  if (metadata.hostavation_checkout_record_id !== checkout.id ||
      metadata.hostavation_flow !== checkout.checkout_type ||
      (checkout.checkout_type === "saas" && metadata.hostavation_payment_id !== checkout.payment_id) ||
      (checkout.checkout_type === "homes" && metadata.hostavation_booking_id !== checkout.booking_id)) {
    await admin.from("xpay_webhook_events").update({
      processing_status: "failed", error_message: "Checkout metadata mismatch",
    }).eq("event_id", String(event.id));
    return json(409, { error: "Checkout metadata mismatch" });
  }

  if (event.type === "checkout.session.completed" && session.paymentStatus !== "paid") {
    await admin.from("xpay_checkout_sessions").update({
      status: "awaiting_payment", last_event_id: String(event.id), updated_at: new Date().toISOString(),
    }).eq("id", checkout.id);
    await admin.from("xpay_webhook_events").update({
      processing_status: "processed", processed_at: new Date().toISOString(),
    }).eq("event_id", String(event.id));
    return json(200, { received: true, awaiting_payment: true });
  }

  if (event.type === "checkout.session.async_payment_failed" || event.type === "checkout.session.expired") {
    const newStatus = event.type.endsWith(".expired") ? "expired" : "failed";
    await admin.from("xpay_checkout_sessions").update({
      status: newStatus, last_event_id: String(event.id), updated_at: new Date().toISOString(),
    }).eq("id", checkout.id);
    await admin.from("xpay_webhook_events").update({
      processing_status: "processed", processed_at: new Date().toISOString(),
    }).eq("event_id", String(event.id));
    return json(200, { received: true, status: newStatus });
  }

  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type) ||
      session.paymentStatus !== "paid") {
    await admin.from("xpay_webhook_events").update({
      processing_status: "ignored", processed_at: new Date().toISOString(),
    }).eq("event_id", String(event.id));
    return json(200, { received: true, ignored: true });
  }

  const amount = Number(session.amountTotal);
  const currency = String(session.currency ?? "").toUpperCase();
  if (!Number.isSafeInteger(amount) || amount !== Number(checkout.amount_minor) ||
      currency !== checkout.currency) {
    await admin.from("xpay_checkout_sessions").update({
      status: "reconciliation_required", last_event_id: String(event.id),
      provider_payload: { mismatch: true, received_amount: amount, received_currency: currency },
      updated_at: new Date().toISOString(),
    }).eq("id", checkout.id);
    await admin.from("xpay_webhook_events").update({
      processing_status: "failed", error_message: "Paid amount or currency mismatch",
    }).eq("event_id", String(event.id));
    return json(409, { error: "Paid amount or currency mismatch; manual reconciliation required" });
  }

  const transactionId = String(session.paymentIntent?.id ?? session.paymentIntentId ?? session.id);
  let rpcResult: any;
  let rpcError: any;
  if (checkout.checkout_type === "saas") {
    const result = await admin.rpc("sf_billing_confirm_provider_payment", {
      p_payment_id: checkout.payment_id,
      p_provider_transaction_id: transactionId,
    });
    rpcResult = result.data;
    rpcError = result.error;
  } else {
    const result = await admin.rpc("hv_confirm_homes_booking_payment", {
      p_booking_id: checkout.booking_id,
      p_provider: "xpay",
      p_provider_transaction_id: transactionId,
      p_amount: amount / 100,
      p_currency_code: currency,
      p_idempotency_key: "xpay_session_" + String(session.id),
      p_verified_payload: {
        event_id: String(event.id),
        checkout_session_id: String(session.id),
        payment_intent_id: transactionId,
        amount_minor: amount,
        currency,
        payment_status: session.paymentStatus,
        signature_verified: true,
      },
    });
    rpcResult = result.data;
    rpcError = result.error;
  }

  if (rpcError) {
    await admin.from("xpay_checkout_sessions").update({
      status: "reconciliation_required", last_event_id: String(event.id),
      provider_payload: { confirmation_error: rpcError.message ?? "Database confirmation failed" },
      updated_at: new Date().toISOString(),
    }).eq("id", checkout.id);
    await admin.from("xpay_webhook_events").update({
      processing_status: "failed", error_message: rpcError.message ?? "Payment confirmation failed",
    }).eq("event_id", String(event.id));
    return json(409, { error: "Payment requires reconciliation" });
  }

  const { error: updateError } = await admin.from("xpay_checkout_sessions").update({
    status: "paid", payment_intent_id: transactionId, last_event_id: String(event.id),
    provider_payload: { event_id: String(event.id), payment_intent_id: transactionId,
      payment_status: session.paymentStatus, paid_amount_minor: amount, currency },
    updated_at: new Date().toISOString(),
  }).eq("id", checkout.id);
  if (updateError) return json(500, { error: "Payment confirmed but checkout record update failed" });

  await admin.from("xpay_webhook_events").update({
    processing_status: "processed", processed_at: new Date().toISOString(),
  }).eq("event_id", String(event.id));
  return json(200, { received: true, processed: true, result: rpcResult ?? null });
});
