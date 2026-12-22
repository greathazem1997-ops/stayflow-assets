import { createClient } from "npm:@supabase/supabase-js@2";
import { parseCalendar } from "./parser.ts";
import { rrulestr } from "npm:rrule@2.8.1";

const MAX_ICS_SIZE = 2 * 1024 * 1024;
const MAX_EVENTS = 1000;
const cors = { "Content-Type": "application/json" };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: cors });
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function allowedUrl(value: string, provider: string) {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (provider === "Airbnb") return h === "airbnb.com" || h.endsWith(".airbnb.com");
    if (provider === "Booking.com") return h === "booking.com" || h.endsWith(".booking.com");
    return false;
  } catch { return false; }
}

async function fetchCalendar(initialUrl: string, provider: string) {
  let current = initialUrl;
  for (let i = 0; i < 4; i++) {
    if (!allowedUrl(current, provider)) throw new Error("Calendar URL or redirect is not allowed.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let res: Response;
    try {
      res = await fetch(current, {
        method: "GET", redirect: "manual", signal: controller.signal,
        headers: { Accept: "text/calendar, text/plain, */*", "User-Agent": "Hostavation-iCal-AutoSync/1.0" },
      });
    } finally { clearTimeout(timer); }
    if ([301,302,303,307,308].includes(res.status)) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("Calendar redirect has no destination.");
      current = new URL(loc, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`Calendar provider returned HTTP ${res.status}.`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_ICS_SIZE || !res.body) throw new Error("Calendar is too large or empty.");
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const {done,value} = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_ICS_SIZE) { await reader.cancel(); throw new Error("Calendar file exceeds 2 MB."); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const all = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) { all.set(c, offset); offset += c.length; }
    const text = new TextDecoder().decode(all);
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Response is not a valid iCalendar file.");
    return text;
  }
  throw new Error("Too many calendar redirects.");
}


async function syncOne(admin: ReturnType<typeof createClient>, c: any) {
  const started = new Date().toISOString();
  const {data: log, error: logErr} = await admin.from("calendar_sync_logs").insert({
    company_id:c.company_id, property_id:c.property_id, connection_id:c.id, sync_type:"import", status:"running",
  }).select("id").single();
  if (logErr || !log) throw new Error("Could not create sync log: " + (logErr?.message || "unknown"));
  let found=0, created=0, updated=0, cancelled=0, conflicts=0, duplicates=0, blocked=0;
  const issues: string[] = [];
  try {
    const {data: property, error: propErr} = await admin.from("properties")
      .select("id,company_id").eq("id",c.property_id).maybeSingle();
    if (propErr || !property || property.company_id !== c.company_id) throw new Error("Property does not belong to the connection company.");
    const events = parseCalendar(await fetchCalendar(c.inbound_ical_url,c.provider));
    found = events.length;
    for (const ev of events) {
      const summary = ev.summary.replace(/\\,/g,",").replace(/\\;/g,";").replace(/\\n/gi," ")
        .trim().replace(/\s+/g," ").toLowerCase();
      if ((c.provider === "Airbnb" && summary === "airbnb (not available)") ||
          (c.provider === "Booking.com" && summary === "closed - not available")) { blocked++; continue; }
      if (!ev.uid || ev.uid.length > 255) { issues.push("An event with an invalid UID was skipped."); continue; }
      const {data: existing,error: exErr} = await admin.from("reservations")
        .select("id,reservation_status,check_in,check_out").eq("company_id",c.company_id)
        .eq("property_id",c.property_id).eq("booking_source",c.provider)
        .eq("external_booking_id",ev.externalId).maybeSingle();
      if (exErr) { conflicts++; issues.push("Could not check existing external booking."); continue; }
      if (existing) {
        if (ev.cancelled) {
          if (["Pending","Confirmed"].includes(existing.reservation_status)) {
            const {error} = await admin.from("reservations").update({reservation_status:"Cancelled"}).eq("id",existing.id);
            if (error) { conflicts++; issues.push("Imported cancellation could not be applied."); } else cancelled++;
          }
          continue;
        }
        if (existing.reservation_status === "Cancelled" ||
            !["Pending","Confirmed"].includes(existing.reservation_status)) continue;
        if (existing.check_in === ev.start && existing.check_out === ev.end) continue;
        const {error} = await admin.from("reservations").update({check_in:ev.start,check_out:ev.end}).eq("id",existing.id);
        if (error) { conflicts++; issues.push("Existing booking could not be updated."); } else updated++;
        continue;
      }
      if (ev.cancelled) continue;
      const {data: same,error: sameErr} = await admin.from("reservations")
        .select("id,reservation_status,booking_source").eq("company_id",c.company_id)
        .eq("property_id",c.property_id).eq("check_in",ev.start).eq("check_out",ev.end);
      if (sameErr) { conflicts++; issues.push("Could not check same-date reservations."); continue; }
      const active = (same || []).filter((r:any) => !["Cancelled","No Show","Checked Out"].includes(r.reservation_status));
      if (active.length) {
        duplicates++;
        if (active.length > 1) { conflicts++; issues.push("Multiple active reservations match the imported dates; event skipped."); }
        continue;
      }
      const {error: insertErr} = await admin.from("reservations").insert({
        company_id:c.company_id, property_id:c.property_id, guest_id:null,
        check_in:ev.start, check_out:ev.end, adults:1, children:0,
        reservation_status:"Confirmed", booking_source:c.provider, external_booking_id:ev.externalId,
        total_amount:0, paid_amount:0, currency:"EGP", payment_status:"Unpaid",
        special_requests:"Imported from external iCal calendar. Guest details pending.",
      });
      if (insertErr) { conflicts++; issues.push("Booking import failed: " + insertErr.message); } else created++;
    }
    const status = conflicts || issues.length ? "partial" : "success";
    const finished = new Date().toISOString();
    const details = {started_at:started,finished_at:finished,duplicates_skipped:duplicates,blocked_events_skipped:blocked,issues:issues.slice(0,30)};
    await admin.from("calendar_sync_logs").update({
      status,events_found:found,reservations_created:created,reservations_updated:updated,
      reservations_cancelled:cancelled,conflicts_count:conflicts,details,
      error_message:issues.length ? issues.slice(0,5).join(" | ") : null,
    }).eq("id",log.id);
    await admin.from("calendar_connections").update({
      last_sync_at:finished,last_sync_status:status,last_sync_error:issues.length ? issues.slice(0,5).join(" | ") : null,
      updated_at:finished,
    }).eq("id",c.id);
    return {connection_id:c.id,provider:c.provider,status,events_found:found,reservations_created:created,
      reservations_updated:updated,reservations_cancelled:cancelled,conflicts_count:conflicts,
      duplicates_skipped:duplicates,blocked_events_skipped:blocked};
  } catch (e) {
    const message = e instanceof Error ? e.message : "Calendar synchronization failed.";
    const finished = new Date().toISOString();
    await admin.from("calendar_sync_logs").update({
      status:"failed",events_found:found,reservations_created:created,reservations_updated:updated,
      reservations_cancelled:cancelled,conflicts_count:conflicts,error_message:message,
      details:{started_at:started,finished_at:finished,duplicates_skipped:duplicates,blocked_events_skipped:blocked,issues:issues.slice(0,30)},
    }).eq("id",log.id);
    await admin.from("calendar_connections").update({
      last_sync_at:finished,last_sync_status:"failed",last_sync_error:message,updated_at:finished,
    }).eq("id",c.id);
    return {connection_id:c.id,provider:c.provider,status:"failed",error:message};
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({error:"Method not allowed."},405);
  const expected = Deno.env.get("ICAL_CRON_SECRET") || "";
  const supplied = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i,"").trim();
  if (!expected || !supplied || !constantTimeEqual(expected,supplied)) return json({error:"Unauthorized."},401);
  const url = Deno.env.get("SUPABASE_URL");
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (!url || !secretKeys) return json({error:"Supabase environment configuration is missing."},500);
  let secretKey: string;
  try { secretKey = JSON.parse(secretKeys).default; } catch { return json({error:"Supabase secret key configuration is invalid."},500); }
  if (!secretKey) return json({error:"Supabase service key is unavailable."},500);
  const admin = createClient(url,secretKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data: connections,error} = await admin.from("calendar_connections")
    .select("id,company_id,property_id,provider,inbound_ical_url,import_enabled")
    .eq("import_enabled",true).not("inbound_ical_url","is",null);
  if (error) return json({error:"Could not load calendar connections.",details:error.message},500);
  const eligible = (connections || []).filter((c:any) =>
    typeof c.inbound_ical_url === "string" && c.inbound_ical_url.trim() &&
    ["Airbnb","Booking.com"].includes(c.provider) && allowedUrl(c.inbound_ical_url,c.provider));
  const results = [];
  for (const c of eligible) results.push(await syncOne(admin,c));
  const counts = {total:results.length,success:results.filter((x:any)=>x.status==="success").length,
    partial:results.filter((x:any)=>x.status==="partial").length,failed:results.filter((x:any)=>x.status==="failed").length};
  return json({success:counts.failed===0,run_at:new Date().toISOString(),counts,results});
});