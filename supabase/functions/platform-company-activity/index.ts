import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

async function companyActivity(req: Request, ctx: any) {
  try {
    if (req.method !== "POST") return Response.json({ error: "Method not allowed." }, { status: 405 });
    const userId = ctx.userClaims?.id;
    if (!userId) return Response.json({ error: "Authentication required." }, { status: 401 });

    const { data: actor, error: actorError } = await ctx.supabase
      .from("profiles")
      .select("id,is_active,is_platform_admin,is_super_admin")
      .eq("id", userId)
      .maybeSingle();
    if (actorError) throw actorError;
    if (!actor || actor.is_active !== true || (actor.is_platform_admin !== true && actor.is_super_admin !== true)) {
      return Response.json({ error: "Platform administrator access required." }, { status: 403 });
    }

    const body = await req.json();
    const companyId = typeof body.company_id === "string" ? body.company_id.trim() : "";
    if (!companyId) return Response.json({ error: "Company ID is required." }, { status: 400 });

    const { data: company, error: companyError } = await ctx.supabaseAdmin
      .from("companies").select("id").eq("id", companyId).maybeSingle();
    if (companyError) throw companyError;
    if (!company) return Response.json({ error: "Company not found." }, { status: 404 });

    const specs = [
      { table: "platform_role_audit_logs", time: "changed_at", actor: "changed_by", source: "Platform roles", action: (r: any) => "Platform role changed: " + (r.old_role || "—") + " → " + (r.new_role || "—"), detail: (r: any) => "Target user: " + r.target_user_id },
      { table: "expense_audit_log", time: "created_at", actor: "performed_by", source: "Expenses", action: (r: any) => "Expense " + (r.action || "updated"), detail: (r: any) => "Expense ID: " + r.expense_id + (r.changes ? " · " + JSON.stringify(r.changes) : "") },
      { table: "maintenance_request_activity", time: "created_at", actor: "actor_id", source: "Maintenance", action: (r: any) => "Maintenance: " + (r.activity_type || "activity"), detail: (r: any) => "Request ID: " + r.maintenance_request_id + (r.details ? " · " + JSON.stringify(r.details) : "") },
      { table: "housekeeping_task_activity", time: "created_at", actor: "actor_id", source: "Housekeeping", action: (r: any) => "Housekeeping: " + (r.activity_type || "activity"), detail: (r: any) => "Task ID: " + r.task_id + (r.details ? " · " + JSON.stringify(r.details) : "") },
      { table: "property_status_audit_logs", time: "created_at", actor: "changed_by", source: "Properties", action: (r: any) => (r.status_type || "Property status") + " changed: " + (r.old_value || "—") + " → " + (r.new_value || "—"), detail: (r: any) => "Property ID: " + r.property_id + (r.change_source ? " · Source: " + r.change_source : "") },
      { table: "employee_department_audit_logs", time: "created_at", actor: "actor_user_id", source: "Departments", action: (r: any) => "Department " + (r.action || "updated"), detail: (r: any) => JSON.stringify({ old: r.old_values, new: r.new_values }) },
      { table: "calendar_sync_logs", time: "created_at", actor: null, source: "Calendar sync", action: (r: any) => "Calendar sync " + (r.status || "completed") + " (" + (r.sync_type || "sync") + ")", detail: (r: any) => "Events: " + (r.events_found || 0) + " · Created: " + (r.reservations_created || 0) + " · Updated: " + (r.reservations_updated || 0) + " · Conflicts: " + (r.conflicts_count || 0) + (r.error_message ? " · " + r.error_message : "") }
    ];

    const batches = await Promise.all(specs.map(async (spec) => {
      let query = ctx.supabaseAdmin.from(spec.table).select("*").eq("company_id", companyId).order(spec.time, { ascending: false }).limit(100);
      const { data, error } = await query;
      if (error) throw new Error(spec.table + ": " + error.message);
      return (data || []).map((row: any) => ({
        id: row.id, occurred_at: row[spec.time], actor_id: spec.actor ? row[spec.actor] : null,
        source: spec.source, action: spec.action(row), details: spec.detail(row)
      }));
    }));

    const events = batches.flat().sort((a: any, b: any) =>
      new Date(b.occurred_at || 0).getTime() - new Date(a.occurred_at || 0).getTime()
    ).slice(0, 200);
    const actorIds = [...new Set(events.map((e: any) => e.actor_id).filter(Boolean))];
    let actorNames: Record<string, string> = {};
    if (actorIds.length) {
      const { data: people, error: peopleError } = await ctx.supabaseAdmin
        .from("profiles").select("id,full_name").in("id", actorIds);
      if (peopleError) throw peopleError;
      for (const person of people || []) actorNames[person.id] = person.full_name || "User";
    }
    return Response.json({ success: true, events: events.map((e: any) => ({ ...e, actor_name: e.actor_id ? (actorNames[e.actor_id] || "User") : "System" })) });
  } catch (error) {
    console.error("Platform company activity error:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Unexpected error." }, { status: 500 });
  }
}

export default { fetch: withSupabase({ auth: "user" }, companyActivity) };
