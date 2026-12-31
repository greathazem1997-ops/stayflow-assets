
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

async function manageSuperAdmin(req: Request, ctx: any) {
  try {
    if (req.method !== "POST") {
      return Response.json(
        { error: "Method not allowed." },
        { status: 405 }
      );
    }

    const userId = ctx.userClaims?.id;

    if (!userId) {
      return Response.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { data: creator, error: creatorError } = await ctx.supabase
      .from("profiles")
      .select("id, company_id, is_active, is_super_admin")
      .eq("id", userId)
      .maybeSingle();

    if (creatorError) throw creatorError;

    if (!creator || creator.is_active !== true) {
      return Response.json(
        { error: "Your account is inactive." },
        { status: 403 }
      );
    }

    const { data: canManageCompanyUsers, error: permissionError } = await ctx.supabase.rpc(
      "hv_has_platform_permission",
      { p_permission: "company_users_manage" }
    );
    if (permissionError) throw permissionError;
    const isPlatformStaffWithPermission = canManageCompanyUsers === true;
    const isSuperAdmin = creator.is_super_admin === true;

    if (!isPlatformStaffWithPermission && !isSuperAdmin) {
      return Response.json(
        { error: "Only platform staff with company user-management permission or a company Super Admin can manage this permission." },
        { status: 403 }
      );
    }

    const body = await req.json();

    const targetUserId =
      typeof body.user_id === "string" ? body.user_id.trim() : "";

    const makeSuperAdmin = body.is_super_admin;

    if (!targetUserId || typeof makeSuperAdmin !== "boolean") {
      return Response.json(
        { error: "Valid user_id and is_super_admin are required." },
        { status: 400 }
      );
    }

    if (targetUserId === userId) {
      return Response.json(
        { error: "You cannot change your own Super Admin permission." },
        { status: 403 }
      );
    }

    const { data: target, error: targetError } = await ctx.supabaseAdmin
      .from("profiles")
      .select("id, company_id, role, is_active, is_super_admin, is_platform_admin")
      .eq("id", targetUserId)
      .maybeSingle();

    if (targetError) throw targetError;

    if (!target) {
      return Response.json(
        { error: "User not found." },
        { status: 404 }
      );
    }

    if (target.is_platform_admin === true) {
      return Response.json(
        { error: "Platform Admin accounts cannot be changed here." },
        { status: 403 }
      );
    }

    if (!isPlatformStaffWithPermission && target.company_id !== creator.company_id) {
      return Response.json(
        { error: "You cannot manage Super Admin permissions outside your company." },
        { status: 403 }
      );
    }

    if (!target.company_id) {
      return Response.json(
        { error: "The target user is not assigned to a company." },
        { status: 400 }
      );
    }

    if (makeSuperAdmin) {
      if (target.is_active !== true) {
        return Response.json(
          { error: "Inactive users cannot become Super Admin." },
          { status: 400 }
        );
      }

      if (!["owner", "admin"].includes(target.role)) {
        return Response.json(
          { error: "Only Owner or Admin can become Super Admin." },
          { status: 400 }
        );
      }
    } else {
      if (target.is_super_admin !== true) {
        return Response.json(
          { error: "This user is not a Super Admin." },
          { status: 400 }
        );
      }

      if (target.is_active === true) {
        const { count, error: countError } = await ctx.supabaseAdmin
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("company_id", target.company_id)
          .eq("is_super_admin", true)
          .eq("is_active", true);

        if (countError) throw countError;

        if ((count || 0) <= 1) {
          return Response.json(
            { error: "You cannot remove the last active Super Admin in this company." },
            { status: 403 }
          );
        }
      }
    }

    const { error: updateError } = await ctx.supabaseAdmin
      .from("profiles")
      .update({ is_super_admin: makeSuperAdmin })
      .eq("id", targetUserId);

    if (updateError) throw updateError;

    return Response.json({
      success: true,
      user_id: targetUserId,
      is_super_admin: makeSuperAdmin,
      message: makeSuperAdmin
        ? "Super Admin permission granted successfully."
        : "Super Admin permission revoked successfully."
    });

  } catch (error) {
    console.error("Manage Super Admin error:", error);

    return Response.json(
      {
        error: error instanceof Error
          ? error.message
          : "An unexpected error occurred."
      },
      { status: 500 }
    );
  }
}

export default {
  fetch: withSupabase({ auth: "user" }, manageSuperAdmin)
};
