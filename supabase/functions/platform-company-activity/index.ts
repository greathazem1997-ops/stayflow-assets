import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { canAccessCompany } from "../_shared/platform-company-access.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed." }, { status: 405, headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Authentication required." }, { status: 401, headers: cors });
    const authClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Invalid session." }, { status: 401, headers: cors });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("id,company_id,is_active,is_platform_admin,is_super_admin").eq("id", authData.user.id).maybeSingle();
    if (actorError) throw actorError;
    const { data: canViewCompanies, error: companyPermissionError } = await authClient.rpc("hv_has_platform_permission", { p_permission: "companies_view" });
    const { data: canViewAudit, error: auditPermissionError } = await authClient.rpc("hv_has_platform_permission", { p_permission: "audit_logs_view" });
    if (companyPermissionError) throw companyPermissionError;
    if (auditPermissionError) throw auditPermissionError;
    const hasCrossCompanyPermission = canViewCompanies === true && canViewAudit === true;
    if (!actor || actor.is_active !== true || (actor.is_platform_admin !== true && actor.is_super_admin !== true && !hasCrossCompanyPermission))
      return Response.json({ error: "Platform company activity permission required." }, { status: 403, headers: cors });
    const body = await req.json();
    const companyId = typeof body.company_id === "string" ? body.company_id.trim() : "";
    if (!companyId) return Response.json({ error: "Company ID is required." }, { status: 400, headers: cors });
    // Platform administrators may inspect any company. A company Super Admin is
    // strictly limited to their own company, even though service_role bypasses RLS.
    if (!canAccessCompany(actor, companyId, hasCrossCompanyPermission)) {
      console.warn("Blocked cross-company platform data access attempt", {
        actor_id: actor.id,
        actor_company_id: actor.company_id,
        requested_company_id: companyId
      });
      return Response.json({ error: "You cannot access another company's data." }, { status: 403, headers: cors });
    }
    const { data: company, error: companyError } = await admin.from("companies").select("id").eq("id", companyId).maybeSingle();
    if (companyError) throw companyError;
    if (!company) return Response.json({ error: "Company not found." }, { status: 404, headers: cors });
    const specs = [
      { table:"platform_role_audit_logs", time:"changed_at", actor:"changed_by", source:"Platform roles", action:(r:any)=>"Platform role changed: "+(r.old_role||"—")+" → "+(r.new_role||"—"), detail:(r:any)=>"Target user: "+r.target_user_id },
      { table:"expense_audit_log", time:"created_at", actor:"performed_by", source:"Expenses", action:(r:any)=>"Expense "+(r.action||"updated"), detail:(r:any)=>"Expense ID: "+r.expense_id+(r.changes?" · "+JSON.stringify(r.changes):"") },
      { table:"maintenance_request_activity", time:"created_at", actor:"actor_id", source:"Maintenance", action:(r:any)=>"Maintenance: "+(r.activity_type||"activity"), detail:(r:any)=>"Request ID: "+r.maintenance_request_id+(r.details?" · "+JSON.stringify(r.details):"") },
      { table:"housekeeping_task_activity", time:"created_at", actor:"actor_id", source:"Housekeeping", action:(r:any)=>"Housekeeping: "+(r.activity_type||"activity"), detail:(r:any)=>"Task ID: "+r.task_id+(r.details?" · "+JSON.stringify(r.details):"") },
      { table:"property_status_audit_logs", time:"created_at", actor:"changed_by", source:"Properties", action:(r:any)=>(r.status_type||"Property status")+" changed: "+(r.old_value||"—")+" → "+(r.new_value||"—"), detail:(r:any)=>"Property ID: "+r.property_id+(r.change_source?" · Source: "+r.change_source:"") },
      { table:"employee_department_audit_logs", time:"created_at", actor:"actor_user_id", source:"Departments", action:(r:any)=>"Department "+(r.action||"updated"), detail:(r:any)=>JSON.stringify({old:r.old_values,new:r.new_values}) },
      { table:"calendar_sync_logs", time:"created_at", actor:null, source:"Calendar sync", action:(r:any)=>"Calendar sync "+(r.status||"completed")+" ("+(r.sync_type||"sync")+")", detail:(r:any)=>"Events: "+(r.events_found||0)+" · Created: "+(r.reservations_created||0)+" · Updated: "+(r.reservations_updated||0)+" · Conflicts: "+(r.conflicts_count||0)+(r.error_message?" · "+r.error_message:"") }
    ];
    const batches = await Promise.all(specs.map(async (spec) => {
      const { data, error } = await admin.from(spec.table).select("*").eq("company_id",companyId).order(spec.time,{ascending:false}).limit(100);
      if (error) throw new Error(spec.table+": "+error.message);
      return (data||[]).map((row:any)=>({id:row.id,occurred_at:row[spec.time],actor_id:spec.actor?row[spec.actor]:null,source:spec.source,action:spec.action(row),details:spec.detail(row)}));
    }));
    const events=batches.flat().sort((a:any,b:any)=>new Date(b.occurred_at||0).getTime()-new Date(a.occurred_at||0).getTime()).slice(0,200);
    const ids=[...new Set(events.map((e:any)=>e.actor_id).filter(Boolean))];
    const names:Record<string,string>={};
    if(ids.length){
      const {data,error}=await admin.from("profiles").select("id,full_name").in("id",ids);
      if(error) throw new Error("profiles actors: "+error.message);
      for(const person of data||[]) names[person.id]=person.full_name||"User";
    }
    return Response.json({success:true,events:events.map((e:any)=>({...e,actor_name:e.actor_id?(names[e.actor_id]||"User"):"System"}))},{headers:cors});
  } catch(error) {
    console.error("Platform company activity error:",error);
    return Response.json({error:error instanceof Error?error.message:"Unexpected error."},{status:500,headers:cors});
  }
});
