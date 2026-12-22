import { createClient } from "npm:@supabase/supabase-js@2";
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


function dateOnly(v: string): string | null {
  const m=v.match(/^(\d{8})/); if(!m)return null;
  const s=m[1],y=+s.slice(0,4),mo=+s.slice(4,6),d=+s.slice(6,8);
  const dt=new Date(Date.UTC(y,mo-1,d));
  if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)return null;
  return s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8);
}
type IcsProp={value:string;params:Record<string,string>};
type RawEvent={props:Record<string,IcsProp[]>};
type EventItem={uid:string;externalId:string;start:string;end:string;cancelled:boolean;summary:string};
function unfoldIcs(input:string):string[]{
 return input.replace(/\r\n/g,"\n").replace(/\r/g,"\n").split("\n").reduce((a,line)=>{
  if(/^[ \t]/.test(line)&&a.length)a[a.length-1]+=line.slice(1);else a.push(line);return a;
 },[] as string[]);
}
function parseProp(line:string):[string,IcsProp]|null{
 const n=line.indexOf(":");if(n<1)return null;
 const left=line.slice(0,n).split(";"),key=left.shift()!.toUpperCase(),params:Record<string,string>={};
 for(const p of left){const i=p.indexOf("=");if(i>0)params[p.slice(0,i).toUpperCase()]=p.slice(i+1).replace(/^"|"$/g,"");}
 return [key,{value:line.slice(n+1).trim(),params}];
}
function prop(e:RawEvent,key:string):IcsProp|undefined{return e.props[key]?.[0];}
function localDateFromParts(y:number,m:number,d:number):string|null{
 return dateOnly(String(y).padStart(4,"0")+String(m).padStart(2,"0")+String(d).padStart(2,"0"));
}
function toDateKey(p:IcsProp):string|null{
 const m=p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);if(!m)return null;
 const y=+m[1],mo=+m[2],d=+m[3];if(!m[4])return localDateFromParts(y,mo,d);
 const hh=+m[4],mm=+m[5],ss=+(m[6]||0);if(hh>23||mm>59||ss>60)return null;
 if(m[7]==="Z"&&p.params.TZID){
  const dt=new Date(Date.UTC(y,mo-1,d,hh,mm,ss));
  try{return new Intl.DateTimeFormat("en-CA",{timeZone:p.params.TZID,year:"numeric",month:"2-digit",day:"2-digit"}).format(dt);}catch{return null;}
 }
 return localDateFromParts(y,mo,d);
}
function wallClockDate(p:IcsProp):Date|null{
 const m=p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);if(!m)return null;
 const dt=new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0),+(m[6]||0)));
 return Number.isNaN(dt.getTime())?null:dt;
}
function daySpan(start:string,end:string):number{
 return Math.max(1,Math.round((Date.parse(end+"T00:00:00Z")-Date.parse(start+"T00:00:00Z"))/86400000));
}
function addDays(key:string,days:number):string{
 const d=new Date(key+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
function dayOffset(from:string,to:string):number{
 return Math.round((Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000);
}
function parseCalendar(input:string):EventItem[]{
 const rawEvents:RawEvent[]=[];let current:RawEvent|null=null;
 for(const line of unfoldIcs(input)){
  if(line.toUpperCase()==="BEGIN:VEVENT"){current={props:{}};continue;}
  if(line.toUpperCase()==="END:VEVENT"){if(current)rawEvents.push(current);current=null;continue;}
  if(!current)continue;const parsed=parseProp(line);if(parsed)(current.props[parsed[0]]||=[]).push(parsed[1]);
 }
 const masters=new Map<string,RawEvent>(),overrides=new Map<string,RawEvent>();
 const rangeOverrides:Array<{uid:string;recurrenceKey:string;event:RawEvent}>=[];
 for(const e of rawEvents){const uid=prop(e,"UID")?.value||"";if(!uid)continue;
  const rid=prop(e,"RECURRENCE-ID");
  if(rid){
   const k=toDateKey(rid);
   if(k){
    overrides.set(uid+"|"+k,e);
    if(rid.params.RANGE?.toUpperCase()==="THISANDFUTURE")rangeOverrides.push({uid,recurrenceKey:k,event:e});
   }
  }else masters.set(uid,e);
 }
 const out:EventItem[]=[],now=new Date(),horizon=new Date(now);
 horizon.setUTCMonth(horizon.getUTCMonth()+12);
 for(const [uid,e] of masters){
  const sp=prop(e,"DTSTART"),ep=prop(e,"DTEND");if(!sp||!ep)continue;
  const sk=toDateKey(sp),ek=toDateKey(ep);if(!sk||!ek||ek<=sk)continue;
  const duration=daySpan(sk,ek),rule=prop(e,"RRULE")?.value,exdates=new Set<string>();
  for(const ex of e.props.EXDATE||[])for(const v of ex.value.split(",")){const k=toDateKey({value:v,params:ex.params});if(k)exdates.add(k);}
  let starts:Date[]=[];
  if(rule){
   const dtstart=wallClockDate(sp);if(!dtstart)continue;
   try{
    const dt=dtstart.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
    const parsed=rrulestr("DTSTART:"+dt+"\nRRULE:"+rule);
    starts=parsed.between(now,horizon,true);
   }catch(err){console.error("RRULE_PARSE_ERROR", err);continue;}
  }else{const d=wallClockDate(sp);if(d)starts=[d];}
  for(const occurrence of starts){
   const key=localDateFromParts(occurrence.getUTCFullYear(),occurrence.getUTCMonth()+1,occurrence.getUTCDate());if(!key)continue;
   const override=overrides.get(uid+"|"+key);if(exdates.has(key)&&!override)continue;
   const ranges=rangeOverrides.filter(x=>x.uid===uid&&x.recurrenceKey<=key).sort((a,b)=>a.recurrenceKey.localeCompare(b.recurrenceKey));
   const range=ranges.length?ranges[ranges.length-1]:undefined;
   let effective=e,os=key,oe=addDays(key,duration);
   if(override){
    effective=override;
    const overrideStart=prop(override,"DTSTART"),overrideEnd=prop(override,"DTEND");
    os=overrideStart?toDateKey(overrideStart)||key:key;
    oe=overrideEnd?toDateKey(overrideEnd)||addDays(os,duration):addDays(os,duration);
   }else if(range){
    effective=range.event;
    const rangeStartProp=prop(range.event,"DTSTART"),rangeEndProp=prop(range.event,"DTEND");
    const rangeStart=rangeStartProp?toDateKey(rangeStartProp):null;
    const rangeEnd=rangeEndProp?toDateKey(rangeEndProp):null;
    if(!rangeStart||!rangeEnd||rangeEnd<=rangeStart)continue;
    os=addDays(key,dayOffset(range.recurrenceKey,rangeStart));
    oe=addDays(os,daySpan(rangeStart,rangeEnd));
   }
   if(!os||!oe||oe<=os)continue;
   const recurring=!!rule||!!override||!!range||exdates.size>0;
   out.push({uid,externalId:recurring?uid+"::"+key:uid,start:os,end:oe,
    cancelled:prop(effective,"STATUS")?.value.toUpperCase()==="CANCELLED",
    summary:prop(effective,"SUMMARY")?.value||prop(e,"SUMMARY")?.value||""});
   if(out.length>=MAX_EVENTS)break;
  }
  if(out.length>=MAX_EVENTS)break;
 }
 return out.slice(0,MAX_EVENTS);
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