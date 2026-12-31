import { assertEquals } from "jsr:@std/assert";
import { canAccessCompany, type PlatformActor } from "./platform-company-access.ts";

const base: PlatformActor = {
  id: "actor",
  company_id: "company-a",
  is_active: true,
  is_platform_admin: false,
  is_super_admin: true,
};

Deno.test("company Super Admin can access their own company", () => {
  assertEquals(canAccessCompany(base, "company-a"), true);
});
Deno.test("company Super Admin cannot access another company", () => {
  assertEquals(canAccessCompany(base, "company-b"), false);
});
Deno.test("inactive platform admin is denied", () => {
  assertEquals(canAccessCompany({ ...base, is_active: false, is_platform_admin: true }, "company-b"), false);
});
Deno.test("active platform admin can access any company", () => {
  assertEquals(canAccessCompany({ ...base, is_platform_admin: true }, "company-b"), true);
});
Deno.test("company Super Admin without a company is denied", () => {
  assertEquals(canAccessCompany({ ...base, company_id: null }, "company-a"), false);
});
