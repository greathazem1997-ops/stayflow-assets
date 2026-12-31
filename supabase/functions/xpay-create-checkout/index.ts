import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://hostavation.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
function asMinorUnits(amount: unknown): number {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Invalid payment amount");
  const minor = Math.round(n * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0) throw new Error("Payment amount is out of range");
  return minor;
}
function cleanCurrency(value: unknown): string {
  const c = String(value ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) throw new Error("Invalid payment currency");
  return c;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const xpayKey = Deno.env.get("XPAY_SECRET_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !xpayKey) {
    return json(503, { error: "Checkout is not configured" });
  }
  if (!xpayKey.startsWith("sk_test_") && !xpayKey.startsWith("sk_live_")) {
    return json(503, { error: "Invalid XPay server key configuration" });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(401, { error: "Authentication required" });

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { error: "Invalid session" });
  const user = userData.user;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }
  const flow = body?.flow;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let target: any;
  let amountMinor = 0;
  let currency = "";
  let title = "";
  let paymentId: string | null = null;
  let bookingId: string | null = null;

  if (flow === "saas") {
    paymentId = String(body.payment_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return json(400, { error: "Invalid payment_id" });
    const { data: payment, error: paymentError } = await admin
      .from("payments")
      .select("id,billing_account_id,invoice_id,status,amount,currency,provider,payment_method_code,initiated_by,provider_payload")
      .eq("id", paymentId).maybeSingle();
    if (paymentError || !payment) return json(404, { error: "Pending billing payment not found" });
    if (payment.status !== "pending" || payment.provider !== "xpay" || payment.payment_method_code !== "xpay_card") {
      return json(409, { error: "Payment is not an eligible XPay pending payment" });
    }
    const { data: account } = await admin.from("billing_accounts")
      .select("id,owner_user_id").eq("id", payment.billing_account_id).maybeSingle();
    const { data: membership } = await admin.from("billing_account_members")
      .select("member_role").eq("billing_account_id", payment.billing_account_id)
      .eq("user_id", user.id).maybeSingle();
    const authorized = account && (
      account.owner_user_id === user.id ||
      ["owner", "billing_admin"].includes(membership?.member_role ?? "")
    );
    if (!authorized) return json(403, { error: "Billing account access denied" });
    target = payment;
    amountMinor = asMinorUnits(payment.amount);
    currency = cleanCurrency(payment.currency);
    title = "Hostavation SaaS subscription";
  } else if (flow === "homes") {
    bookingId = String(body.booking_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return json(400, { error: "Invalid booking_id" });
    const { data: booking, error: bookingError } = await admin
      .from("booking_core")
      .select("id,listing_id,guest_user_id,source,booking_status,payment_status,total_amount,booking_currency,pending_expires_at")
      .eq("id", bookingId).maybeSingle();
    if (bookingError || !booking) return json(404, { error: "Homes booking not found" });
    if (booking.guest_user_id !== user.id) return json(403, { error: "Booking owner mismatch" });
    const { data: listing, error: listingError } = await admin.from("marketplace_listings")
      .select("booking_mode,host_user_id,company_id").eq("id", booking.listing_id).maybeSingle();
    if (listingError || !listing) return json(404, { error: "Homes listing not found" });
    const { data: hostActive, error: hostActiveError } = await admin.rpc("hv_is_active_marketplace_host", {
      p_user_id: listing.host_user_id,
      p_company_id: listing.company_id,
    });
    if (hostActiveError) return json(503, { error: "Host eligibility could not be verified; retry checkout shortly." });
    if (hostActive !== true) return json(409, { error: "This Host account is not currently active. Payment cannot be started." });
    const expectedBookingStatus = listing.booking_mode === "request_to_book" ? "accepted"
      : listing.booking_mode === "instant" ? "pending" : null;
    if (booking.source !== "homes" || !expectedBookingStatus || booking.booking_status !== expectedBookingStatus ||
        booking.payment_status !== "unpaid" || !booking.pending_expires_at ||
        new Date(booking.pending_expires_at).getTime() <= Date.now()) {
      return json(409, { error: "Booking is not payable or its payment hold expired" });
    }
    // XPay Checkout Sessions cannot expire in less than 30 minutes. Never
    // start a session that could outlive the current booking inventory hold.
    if (new Date(booking.pending_expires_at).getTime() < Date.now() + 32 * 60 * 1000) {
      return json(409, {
        error: "Homes payment hold must have at least 32 minutes remaining before checkout can start.",
        code: "BOOKING_HOLD_TOO_SHORT",
      });
    }
    target = booking;
    amountMinor = asMinorUnits(booking.total_amount);
    currency = cleanCurrency(booking.booking_currency);
    title = "Hostavation Homes reservation";
  } else {
    return json(400, { error: "flow must be saas or homes" });
  }


  const attemptKey = String(body.idempotency_key ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(attemptKey)) {
    return json(400, { error: "A UUID idempotency_key is required for each checkout attempt" });
  }
  const requestKey = "hv_" + flow + "_" + (paymentId ?? bookingId) + "_" + attemptKey;
  const activeQuery = admin.from("xpay_checkout_sessions").select("*")
    .in("status", ["open", "awaiting_payment"]);
  const { data: activeSession } = flow === "saas"
    ? await activeQuery.eq("payment_id", paymentId).maybeSingle()
    : await activeQuery.eq("booking_id", bookingId).maybeSingle();
  if (activeSession?.checkout_url) {
    return json(200, { checkout_url: activeSession.checkout_url, session_id: activeSession.xpay_session_id, reused: true });
  }
  const { data: existing, error: existingError } = await admin
    .from("xpay_checkout_sessions").select("*").eq("request_key", requestKey).maybeSingle();
  if (existingError) return json(500, { error: "Could not read checkout state" });
  if (existing?.checkout_url && ["open", "awaiting_payment"].includes(existing.status)) {
    return json(200, { checkout_url: existing.checkout_url, session_id: existing.xpay_session_id, reused: true });
  }
  if (existing?.status === "creating") {
    return json(409, { error: "Checkout creation is already in progress; retry shortly" });
  }
  if (existing?.status === "paid") return json(409, { error: "This payment has already been completed" });

  const insertPayload = {
    checkout_type: flow,
    payment_id: paymentId,
    booking_id: bookingId,
    created_by: user.id,
    request_key: requestKey,
    amount_minor: amountMinor,
    currency,
    status: "creating",
  };
  let checkoutRowId: string;
  if (existing?.id) {
    const { data: reset, error: resetError } = await admin.from("xpay_checkout_sessions")
      .update({ ...insertPayload, status: "creating", checkout_url: null, xpay_session_id: null,
        provider_payload: {}, updated_at: new Date().toISOString() })
      .eq("id", existing.id).select("id").single();
    if (resetError || !reset) return json(409, { error: "Previous checkout cannot be restarted safely" });
    checkoutRowId = reset.id;
  } else {
    const { data: created, error: insertError } = await admin.from("xpay_checkout_sessions")
      .insert(insertPayload).select("id").single();
    if (insertError || !created) {
      if (insertError?.code === "23505") return json(409, { error: "Checkout request already exists; retry shortly" });
      return json(500, { error: "Could not initialize checkout" });
    }
    checkoutRowId = created.id;
  }

  const returnPath = flow === "saas"
    ? "https://hostavation.com/billing?payment=processing"
    : "https://hostavation.com/guest-dashboard?payment=processing";
  const xpayBody = {
    expiresAfterMinutes: 30,
    // Homes only supports immediate card settlement in phase one. Fawry is asynchronous
    // and can settle after the inventory hold expires.
    ...(flow === "homes" ? { paymentMethodTypes: ["card"] } : {}),
    afterCompletion: {
      type: "redirect",
      redirect: { url: returnPath },
    },
    lineItems: [{
      priceData: {
        currency,
        unitAmount: amountMinor,
        productData: { name: title },
      },
      quantity: 1,
    }],
    metadata: {
      hostavation_flow: flow,
      hostavation_payment_id: paymentId ?? "",
      hostavation_booking_id: bookingId ?? "",
      hostavation_checkout_record_id: checkoutRowId,
    },
  };

  let response: Response;
  let xpaySession: any;
  try {
    response = await fetch("https://api.xpay.app/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + xpayKey,
        "Content-Type": "application/json",
        "Idempotency-Key": requestKey,
      },
      body: JSON.stringify(xpayBody),
    });
    xpaySession = await response.json();
  } catch {
    await admin.from("xpay_checkout_sessions").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", checkoutRowId);
    return json(502, { error: "XPay could not be reached" });
  }
  if (!response.ok || !xpaySession?.id || !xpaySession?.url ||
      Number(xpaySession.amountTotal) !== amountMinor ||
      String(xpaySession.currency).toUpperCase() !== currency ||
      typeof xpaySession.livemode !== "boolean" ||
      xpaySession.livemode !== xpayKey.startsWith("sk_live_")) {
    await admin.from("xpay_checkout_sessions").update({
      status: "failed", provider_payload: { xpay_error: xpaySession ?? null },
      updated_at: new Date().toISOString(),
    }).eq("id", checkoutRowId);
    return json(502, { error: "XPay did not return a matching checkout session" });
  }

  const { error: saveError } = await admin.from("xpay_checkout_sessions").update({
    xpay_session_id: xpaySession.id,
    checkout_url: xpaySession.url,
    status: "open",
    provider_payload: {
      object: xpaySession.object ?? "checkout.session",
      livemode: xpaySession.livemode ?? false,
      expires_at: xpaySession.expiresAt ?? null,
    },
    updated_at: new Date().toISOString(),
  }).eq("id", checkoutRowId);
  if (saveError) return json(500, { error: "Checkout was created but could not be saved; contact support" });

  return json(200, { checkout_url: xpaySession.url, session_id: xpaySession.id, reused: false });
});
