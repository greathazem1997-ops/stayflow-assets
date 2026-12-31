
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

async function updateEmployeeDetails(req: Request, ctx: any) {
  try {
    if (req.method !== "POST") {
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    }

    const userId = ctx.userClaims?.id;

    if (!userId) {
      return Response.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: creator, error: creatorError } = await ctx.supabase
      .from("profiles")
      .select("id, company_id, role, is_active, is_super_admin")
      .eq("id", userId)
      .maybeSingle();

    if (creatorError) throw creatorError;

    if (!creator || creator.is_active !== true) {
      return Response.json({ error: "Your account is inactive." }, { status: 403 });
    }

    const { data: canManageCompanyUsers, error: permissionError } = await ctx.supabase.rpc(
      "hv_has_platform_permission",
      { p_permission: "company_users_manage" }
    );
    if (permissionError) throw permissionError;

    const isSuperAdmin = creator.is_super_admin === true;
    const isPlatformStaffWithPermission = canManageCompanyUsers === true;
    const canManage =
      isPlatformStaffWithPermission ||
      isSuperAdmin ||
      ["owner", "admin"].includes(creator.role);

    if (!canManage) {
      return Response.json({ error: "You are not allowed to manage employees." }, { status: 403 });
    }

    const body = await req.json();

    const targetUserId =
      typeof body.user_id === "string" ? body.user_id.trim() : "";

    if (!targetUserId) {
      return Response.json({ error: "User ID is required." }, { status: 400 });
    }

    if (targetUserId === userId) {
      return Response.json({ error: "You cannot modify your own account here." }, { status: 403 });
    }

    const { data: target, error: targetError } = await ctx.supabaseAdmin
      .from("profiles")
      .select("id, company_id, department, role, is_super_admin, is_platform_admin")
      .eq("id", targetUserId)
      .maybeSingle();

    if (targetError) throw targetError;

    if (!target) {
      return Response.json({ error: "Employee not found." }, { status: 404 });
    }

        if (
      target.is_super_admin === true ||
      target.is_platform_admin === true
    ) {
      return Response.json({
        error: "Privileged administrator accounts cannot be modified here."
      }, { status: 403 });
    }

    if (
  !isSuperAdmin &&
  !isPlatformStaffWithPermission &&
  target.company_id !== creator.company_id
) {
  return Response.json({
    error: "You cannot manage users from another company."
  }, { status: 403 });
}

    if (
      !isSuperAdmin &&
      !isPlatformStaffWithPermission &&
      target.role !== "employee"
    ) {
      return Response.json({
        error: "Only Super Admin or platform staff with company_users_manage can modify Admin or Owner accounts."
      }, { status: 403 });
    }

    const updates: Record<string, unknown> = {};

    if (typeof body.full_name === "string") {
      const name = body.full_name.trim();

      if (!name) {
        return Response.json({ error: "Employee name cannot be empty." }, { status: 400 });
      }

      updates.full_name = name;
    }

    if (typeof body.phone === "string") {
      updates.phone = body.phone.trim() || null;
    }

    if (typeof body.job_title === "string") {
      updates.job_title = body.job_title.trim() || null;
    }

    if (typeof body.is_active === "boolean") {
      updates.is_active = body.is_active;
    }

    if (Object.prototype.hasOwnProperty.call(body, "company_id")) {
      if (!isSuperAdmin && !isPlatformStaffWithPermission) {
        return Response.json({ error: "Only Super Admin or Platform Admin can change the company." }, { status: 403 });
      }

      if (typeof body.company_id !== "string" || !body.company_id.trim()) {
        return Response.json({ error: "A valid company is required." }, { status: 400 });
      }

      const companyId = body.company_id.trim();

      const { data: company, error: companyError } = await ctx.supabaseAdmin
        .from("companies")
        .select("id, name, is_active")
        .eq("id", companyId)
        .maybeSingle();

      if (companyError) throw companyError;

      if (!company || company.is_active !== true) {
        return Response.json({ error: "Selected company was not found or is inactive." }, { status: 400 });
      }

      updates.company_id = companyId;
    }

    const targetCompanyId =
      typeof updates.company_id === "string"
        ? updates.company_id
        : target.company_id;

    if (typeof body.department === "string") {
      const department = body.department.trim();

      if (department) {
        const unchangedLegacyValue =
          department === (target.department || "") &&
          targetCompanyId === target.company_id;

        if (!unchangedLegacyValue) {
          const { data: departmentRecord, error: departmentLookupError } =
            await ctx.supabaseAdmin
              .from("employee_departments")
              .select("id")
              .eq("company_id", targetCompanyId)
              .eq("name", department)
              .eq("is_active", true)
              .maybeSingle();

          if (departmentLookupError) throw departmentLookupError;

          if (!departmentRecord) {
            return Response.json(
              { error: "Please select an active department belonging to this company." },
              { status: 400 }
            );
          }
        }
      }

      updates.department = department || null;
    } else if (targetCompanyId !== target.company_id) {
      // Do not carry a department label from the previous company.
      updates.department = null;
    }

    if (!Object.keys(updates).length) {
      return Response.json({ error: "No valid changes were provided." }, { status: 400 });
    }

    const { data: updated, error: updateError } = await ctx.supabaseAdmin
      .from("profiles")
      .update(updates)
      .eq("id", targetUserId)
      .select("id, full_name, phone, department, job_title, role, is_active, company_id")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updated) {
      throw new Error("Employee details could not be updated.");
    }

    return Response.json({
      success: true,
      message: "Employee details updated successfully.",
      employee: updated
    });

    } catch (error) {
    console.error("Update employee details error:", error);

    return Response.json({
      error: error instanceof Error ? error.message : "An unexpected error occurred."
    }, { status: 500 });
  }
}

export default {
  fetch: withSupabase({ auth: "user" }, updateEmployeeDetails)
};
