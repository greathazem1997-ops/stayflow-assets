
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

async function createEmployee(req: Request, ctx: any) {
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

    const { data: creator, error: creatorError } =
      await ctx.supabase
        .from("profiles")
        .select(
          "id, company_id, role, is_active, is_super_admin, is_platform_admin"
        )
        .eq("id", userId)
        .maybeSingle();

    if (creatorError) throw creatorError;

    if (!creator || creator.is_active !== true) {
      return Response.json(
        { error: "Your account is inactive." },
        { status: 403 }
      );
    }

    const isPlatformAdmin =
      creator.is_platform_admin === true;

    const isSuperAdmin =
      creator.is_super_admin === true;

    const canManage =
      isPlatformAdmin ||
      isSuperAdmin ||
      ["owner", "admin"].includes(creator.role);

    if (!canManage) {
      return Response.json(
        { error: "You are not allowed to create employees." },
        { status: 403 }
      );
    }

    const body = await req.json();

    const fullName =
      typeof body.full_name === "string"
        ? body.full_name.trim()
        : "";

    const email =
      typeof body.email === "string"
        ? body.email.trim().toLowerCase()
        : "";

    const password =
      typeof body.password === "string"
        ? body.password
        : "";

    const phone =
      typeof body.phone === "string"
        ? body.phone.trim()
        : "";

    const jobTitle =
      typeof body.job_title === "string"
        ? body.job_title.trim()
        : "";

    const department =
      typeof body.department === "string"
        ? body.department.trim()
        : "";

    if (!fullName || !email || !password) {
      return Response.json(
        { error: "Name, email and password are required." },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return Response.json(
        { error: "Password must be at least 8 characters." },
        { status: 400 }
      );
    }

    // Platform Admin can create users in any active company.
    // All other managers are strictly restricted to their own company.
    let companyId: string;

    if (isPlatformAdmin) {
      companyId =
        typeof body.company_id === "string"
          ? body.company_id
          : "";

      if (!companyId) {
        return Response.json(
          { error: "A company must be selected." },
          { status: 400 }
        );
      }
    } else {
      if (!creator.company_id) {
        return Response.json(
          { error: "Your account is not assigned to a company." },
          { status: 403 }
        );
      }

      if (
        body.company_id &&
        body.company_id !== creator.company_id
      ) {
        return Response.json(
          {
            error:
              "You can only create employees within your own company."
          },
          { status: 403 }
        );
      }

      companyId = creator.company_id;
    }

    const { data: company, error: companyError } =
      await ctx.supabaseAdmin
        .from("companies")
        .select("id, is_active")
        .eq("id", companyId)
        .maybeSingle();

    if (companyError) throw companyError;

    if (!company || company.is_active !== true) {
      return Response.json(
        { error: "Company not found or inactive." },
        { status: 400 }
      );
    }

    if (department) {
      const { data: departmentRecord, error: departmentLookupError } =
        await ctx.supabaseAdmin
          .from("employee_departments")
          .select("id")
          .eq("company_id", companyId)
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

    const { data: authData, error: authError } =
      await ctx.supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName
        }
      });

    if (authError) {
      return Response.json(
        { error: authError.message },
        { status: 400 }
      );
    }

    const newUserId = authData.user.id;

    const { data: updatedProfile, error: profileError } =
      await ctx.supabaseAdmin
        .from("profiles")
        .update({
          company_id: companyId,
          full_name: fullName,
          phone: phone || null,
          job_title: jobTitle || null,
          department: department || null,
          role: "employee",
          is_active: true,
          is_super_admin: false
        })
        .eq("id", newUserId)
        .select("id")
        .maybeSingle();

    if (profileError || !updatedProfile) {
      const { error: deleteError } =
        await ctx.supabaseAdmin.auth.admin.deleteUser(newUserId);

      if (deleteError) {
        console.error(
          "Failed to roll back Auth user:",
          deleteError
        );
      }

      throw profileError || new Error(
        "The employee profile could not be updated."
      );
    }

    return Response.json({
      success: true,
      message: "Employee created successfully.",
      employee: {
        id: newUserId,
        full_name: fullName,
        email,
        company_id: companyId,
        role: "employee"
      }
    });

  } catch (error) {
    console.error("Create employee error:", error);

    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred."
      },
      { status: 500 }
    );
  }
}

export default {
  fetch: withSupabase(
    { auth: "user" },
    createEmployee
  )
};
