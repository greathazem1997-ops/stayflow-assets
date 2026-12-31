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
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Authentication required." }, { status: 401, headers: cors });
    const authClient = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return Response.json({ error: "Invalid session." }, { status: 401, headers: cors });
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("id,company_id,is_active,is_platform_admin,is_super_admin").eq("id", authData.user.id).maybeSingle();
    if (actorError) throw actorError;
    const { data: canViewCompanies, error: companyPermissionError } = await authClient.rpc("hv_has_platform_permission", { p_permission: "companies_view" });
    const { data: canViewUsers, error: usersPermissionError } = await authClient.rpc("hv_has_platform_permission", { p_permission: "users_view" });
    if (companyPermissionError) throw companyPermissionError;
    if (usersPermissionError) throw usersPermissionError;
    const hasCrossCompanyPermission = canViewCompanies === true;
    if (!actor || actor.is_active !== true || (actor.is_super_admin !== true && !hasCrossCompanyPermission))
      return Response.json({ error: "Platform company profile permission required." }, { status: 403, headers: cors });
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
    const { data: properties, error: propertiesError } = await admin.from("properties")
      .select("id,property_name,property_type,location,status,occupancy_status,created_at")
      .eq("company_id", companyId).order("property_name", { ascending: true });
    if (propertiesError) throw new Error("properties: " + propertiesError.message);
    let users: any[] = [];
    if (canViewUsers === true) {
      const { data: userRows, error: usersError } = await admin.from("profiles")
        .select("id,full_name,role,is_active,is_platform_admin,is_super_admin,phone,job_title,department,created_at")
        .eq("company_id", companyId).order("created_at", { ascending: false });
      if (usersError) throw new Error("profiles: " + usersError.message);
      users = userRows || [];
    }
    return Response.json({
      success: true,
      properties: properties || [],
      users,
      permissions: { can_view_users: canViewUsers === true }
    }, { headers: cors });
  } catch (error) {
    console.error("Platform company profile data error:", error);
    return Response.json({ error: error instanceof Error ? error.message : "Unexpected error." }, { status: 500, headers: cors });
  }
});
