import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

async function manageEmployeeDepartments(req: Request, ctx: any) {
  try {
    if (req.method !== "POST") {
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    }

    const userId = ctx.userClaims?.id;
    if (!userId) {
      return Response.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: actor, error: actorError } = await ctx.supabase
      .from("profiles")
      .select("id, company_id, role, is_active, is_super_admin")
      .eq("id", userId)
      .maybeSingle();

    if (actorError) throw actorError;
    if (!actor || actor.is_active !== true) {
      return Response.json({ error: "Your account is inactive." }, { status: 403 });
    }

    const { data: canManageCompanyUsers, error: permissionError } = await ctx.supabase.rpc(
      "hv_has_platform_permission",
      { p_permission: "company_users_manage" }
    );
    if (permissionError) throw permissionError;

    const isPlatformStaffWithPermission = canManageCompanyUsers === true;
    const canManage =
      isPlatformStaffWithPermission ||
      actor.is_super_admin === true ||
      ["owner", "admin"].includes(actor.role);

    if (!canManage) {
      return Response.json({ error: "You are not allowed to manage departments." }, { status: 403 });
    }

    const body = await req.json();
    const action = typeof body.action === "string" ? body.action : "";
    let companyId = actor.company_id;

    if (isPlatformStaffWithPermission) {
      companyId = typeof body.company_id === "string" ? body.company_id.trim() : "";
    } else if (body.company_id && body.company_id !== actor.company_id) {
      return Response.json({ error: "You can only manage departments in your own company." }, { status: 403 });
    }

    if (!companyId) {
      return Response.json({ error: "A company must be selected." }, { status: 400 });
    }

    const { data: company, error: companyError } = await ctx.supabaseAdmin
      .from("companies")
      .select("id, is_active")
      .eq("id", companyId)
      .maybeSingle();

    if (companyError) throw companyError;
    if (!company || company.is_active !== true) {
      return Response.json({ error: "Company not found or inactive." }, { status: 400 });
    }

    async function writeAudit(actionName: string, departmentId: string, oldValues: unknown, newValues: unknown) {
      const { error } = await ctx.supabaseAdmin
        .from("employee_department_audit_logs")
        .insert({
          company_id: companyId,
          department_id: departmentId,
          actor_user_id: userId,
          action: actionName,
          old_values: oldValues,
          new_values: newValues
        });
      if (error) throw error;
    }

    if (action === "create") {
      const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
      if (!name) return Response.json({ error: "Department name is required." }, { status: 400 });
      if (name.length > 80) return Response.json({ error: "Department name must be 80 characters or fewer." }, { status: 400 });

      const { data, error } = await ctx.supabaseAdmin
        .from("employee_departments")
        .insert({ company_id: companyId, name, is_active: true })
        .select("id, company_id, name, description, is_active")
        .single();

      if (error) {
        if (error.code === "23505") return Response.json({ error: "A department with this name already exists." }, { status: 409 });
        throw error;
      }
      try {
        await writeAudit("created", data.id, null, { name: data.name, is_active: data.is_active });
      } catch (auditError) {
        await ctx.supabaseAdmin.from("employee_departments").delete().eq("id", data.id).eq("company_id", companyId);
        throw auditError;
      }
      return Response.json({ success: true, department: data });
    }

    const departmentId = typeof body.department_id === "string" ? body.department_id.trim() : "";
    if (!departmentId) return Response.json({ error: "Department ID is required." }, { status: 400 });

    const { data: department, error: departmentError } = await ctx.supabaseAdmin
      .from("employee_departments")
      .select("id, company_id, name, is_active")
      .eq("id", departmentId)
      .eq("company_id", companyId)
      .maybeSingle();

    if (departmentError) throw departmentError;
    if (!department) return Response.json({ error: "Department not found in this company." }, { status: 404 });

    if (action === "rename") {
      const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
      if (!name) return Response.json({ error: "Department name is required." }, { status: 400 });
      if (name.length > 80) return Response.json({ error: "Department name must be 80 characters or fewer." }, { status: 400 });

      const { data: renamed, error: renameError } = await ctx.supabaseAdmin
        .from("employee_departments")
        .update({ name, updated_at: new Date().toISOString() })
        .eq("id", departmentId)
        .eq("company_id", companyId)
        .select("id, company_id, name, description, is_active")
        .maybeSingle();

      if (renameError) {
        if (renameError.code === "23505") return Response.json({ error: "A department with this name already exists." }, { status: 409 });
        throw renameError;
      }

      const { error: profilesError } = await ctx.supabaseAdmin
        .from("profiles")
        .update({ department: name })
        .eq("company_id", companyId)
        .eq("department", department.name);

      if (profilesError) {
        await ctx.supabaseAdmin
          .from("employee_departments")
          .update({ name: department.name, updated_at: new Date().toISOString() })
          .eq("id", departmentId)
          .eq("company_id", companyId);
        throw profilesError;
      }

      try {
        await writeAudit("renamed", departmentId, { name: department.name }, { name: renamed.name });
      } catch (auditError) {
        await ctx.supabaseAdmin.from("profiles").update({ department: department.name }).eq("company_id", companyId).eq("department", name);
        await ctx.supabaseAdmin.from("employee_departments").update({ name: department.name, updated_at: new Date().toISOString() }).eq("id", departmentId).eq("company_id", companyId);
        throw auditError;
      }

      return Response.json({ success: true, department: renamed });
    }

    if (action === "set_active") {
      const isActive = body.is_active === true;

      if (!isActive) {
        const { count, error: usageError } = await ctx.supabaseAdmin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("department", department.name);

        if (usageError) throw usageError;
        if ((count || 0) > 0) {
          return Response.json({
            error: "This department is assigned to " + count + " employee(s). Reassign them before deactivating it."
          }, { status: 409 });
        }
      }

      const { data: updated, error: updateError } = await ctx.supabaseAdmin
        .from("employee_departments")
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq("id", departmentId)
        .eq("company_id", companyId)
        .select("id, company_id, name, description, is_active")
        .maybeSingle();

      if (updateError) throw updateError;
      try {
        await writeAudit(isActive ? "activated" : "deactivated", departmentId,
          { name: department.name, is_active: department.is_active },
          { name: updated.name, is_active: updated.is_active });
      } catch (auditError) {
        await ctx.supabaseAdmin.from("employee_departments")
          .update({ is_active: department.is_active, updated_at: new Date().toISOString() })
          .eq("id", departmentId).eq("company_id", companyId);
        throw auditError;
      }
      return Response.json({ success: true, department: updated });
    }

    return Response.json({ error: "Unsupported department action." }, { status: 400 });
  } catch (error) {
    console.error("Manage employee departments error:", error);
    return Response.json({
      error: error instanceof Error ? error.message : "An unexpected error occurred."
    }, { status: 500 });
  }
}

export default {
  fetch: withSupabase({ auth: "user" }, manageEmployeeDepartments)
};
