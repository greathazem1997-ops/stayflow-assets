import { assertEquals } from "jsr:@std/assert";
import { canAccessCompany, type PlatformActor } from "./platform-company-access.ts";

const companySuperAdmin: PlatformActor = {
  id: "actor",
  company_id: "company-a",
  is_active: true,
  is_platform_admin: false,
  is_super_admin: true,
};

Deno.test("company Super Admin can access their own company", () => {
  assertEquals(canAccessCompany(companySuperAdmin, "company-a"), true);
});
Deno.test("company Super Admin cannot access another company", () => {
  assertEquals(canAccessCompany(companySuperAdmin, "company-b"), false);
});
Deno.test("inactive platform admin is denied", () => {
  assertEquals(canAccessCompany({ ...companySuperAdmin, is_active: false, is_platform_admin: true }, "company-b"), false);
});
Deno.test("legacy platform admin flag does not bypass granular permission checks", () => {
  assertEquals(canAccessCompany({ ...companySuperAdmin, is_platform_admin: true, is_super_admin: false }, "company-b"), false);
});
Deno.test("legacy platform admin with explicit cross-company permission can access another company", () => {
  assertEquals(canAccessCompany({ ...companySuperAdmin, is_platform_admin: true, is_super_admin: false }, "company-b", true), true);
});
Deno.test("company Super Admin without a company is denied", () => {
  assertEquals(canAccessCompany({ ...companySuperAdmin, company_id: null }, "company-a"), false);
});
Deno.test("permission-verified platform staff can access another company", () => {
  assertEquals(canAccessCompany({ ...companySuperAdmin, is_super_admin: false }, "company-b", true), true);
});
Deno.test("platform staff without cross-company permission remains denied", () => {
  assertEquals(canAccessCompany({ ...companySuperAdmin, is_super_admin: false }, "company-b", false), false);
});
