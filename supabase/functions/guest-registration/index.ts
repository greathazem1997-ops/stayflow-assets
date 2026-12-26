import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const URL = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(URL, KEY, { auth: { persistSession: false } });
const BUCKET = "direct-booking-guest-documents";
const MAX = 10 * 1024 * 1024;
const MIME: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};

async function getLink(token: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(token)) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token.toLowerCase()));
  const hex = [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, "0")).join("");
  const { data: link } = await admin.from("guest_registration_links")
    .select("id,company_id,reservation_id,token_hash,status,expires_at")
    .eq("token_hash", hex).maybeSingle();
  if (!link || link.status !== "active") return null;
  if (new Date(link.expires_at).getTime() <= Date.now()) {
    // Persist expiry and its audit event atomically before rejecting the request.
    // The SQL helper is service_role-only and changes only an active, expired link.
    const { error: expiryError } = await admin.rpc("sf_expire_guest_registration_link", {
      p_link_id: link.id,
    });
    if (expiryError) console.error("Could not persist expired registration link:", expiryError.message);
    return null;
  }
  return link;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const action = String(body.action || "");
    const token = String(body.token || "");
    if (!/^[a-fA-F0-9]{64}$/.test(token)) return json({ error: "Invalid registration token" }, 400);

    if (action === "lookup") {
      const link = await getLink(token);
      if (!link) return json({ valid: false, message: "This registration link is expired or unavailable." });
      const { data: reservation, error } = await admin.from("reservations")
        .select("id,company_id,property_id,guest_id,check_in,check_out,adults,children,booking_source,reservation_status,archived_at")
        .eq("id", link.reservation_id).eq("company_id", link.company_id).maybeSingle();
      if (error || !reservation || reservation.archived_at ||
          !["Pending", "Confirmed", "Checked In"].includes(reservation.reservation_status))
        return json({ valid: false, message: "This reservation is not available for registration." });

      const [{ data: property }, guestResult] = await Promise.all([
        admin.from("properties").select("property_name").eq("id", reservation.property_id)
          .eq("company_id", link.company_id).maybeSingle(),
        reservation.guest_id
          ? admin.from("guests").select("full_name,phone,email,nationality")
              .eq("id", reservation.guest_id).eq("company_id", link.company_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const guest = guestResult.data;
      return json({
        valid: true, property_name: property?.property_name || "Your accommodation",
        booking_source: reservation.booking_source, check_in: reservation.check_in, check_out: reservation.check_out,
        adults: reservation.adults, children: reservation.children,
        primary_guest: guest ? { full_name: guest.full_name, phone: guest.phone, email: guest.email, nationality: guest.nationality } : null,
      });
    }

    if (action === "create_upload") {
      const link = await getLink(token);
      if (!link) return json({ error: "Registration link is expired or unavailable." }, 410);

      // Re-check reservation eligibility before issuing any upload capability.
      // A link must not authorize uploads after its reservation is cancelled or archived.
      const { data: reservation, error: reservationError } = await admin.from("reservations")
        .select("id,reservation_status,archived_at")
        .eq("id", link.reservation_id)
        .eq("company_id", link.company_id)
        .maybeSingle();
      if (reservationError || !reservation || reservation.archived_at ||
          !["Pending", "Confirmed", "Checked In"].includes(reservation.reservation_status)) {
        return json({ error: "This reservation is not available for registration." }, 410);
      }

      const fileName = String(body.fileName || "identity-document").slice(0, 180);
      const mimeType = String(body.mimeType || "");
      const fileSize = Number(body.fileSize);
      if (!MIME[mimeType] || !Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX)
        return json({ error: "Unsupported file type or file size. Maximum 10 MB." }, 400);
      const prefix = "guest-registration/" + link.token_hash + "/";
      const path = prefix + crypto.randomUUID() + "." + MIME[mimeType];
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data) return json({ error: "Could not prepare secure upload." }, 500);
      return json({ signedUrl: data.signedUrl, path, token: data.token, fileName, mimeType, fileSize });
    }

    if (action === "submit") {
      const link = await getLink(token);
      if (!link) return json({ error: "Registration link is expired or unavailable." }, 410);
      const payload = body.payload;
      if (!payload || typeof payload !== "object" || !payload.main || !Array.isArray(payload.companions))
        return json({ error: "Invalid registration data." }, 400);
      const docs = [payload.main.document, ...payload.companions.map((x: any) => x.document).filter(Boolean)];
      for (const doc of docs) {
        if (!doc || typeof doc.path !== "string" || !doc.path.startsWith("guest-registration/" + link.token_hash + "/"))
          return json({ error: "An uploaded document is missing or invalid." }, 400);
        const { data: objects, error } = await admin.storage.from(BUCKET).list(
          "guest-registration/" + link.token_hash, { search: doc.path.split("/").pop(), limit: 5 }
        );
        if (error || !objects?.some((o: any) => o.name === doc.path.split("/").pop()))
          return json({ error: "An uploaded document could not be verified." }, 400);
      }
      const { data, error } = await admin.rpc("sf_submit_guest_registration", { p_token: token, p_payload: payload });
      if (error) return json({ error: error.message || "Could not save registration." }, 400);
      return json(data || { success: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, 500);
  }
});