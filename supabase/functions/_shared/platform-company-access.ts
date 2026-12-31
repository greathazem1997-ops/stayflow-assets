export type PlatformActor = {
  id: string;
  company_id: string | null;
  is_active: boolean;
  is_platform_admin: boolean;
  is_super_admin: boolean;
};

/**
 * Service-role Edge Functions must enforce tenant scope explicitly because
 * service_role bypasses RLS. Only an active platform administrator may cross
 * company boundaries; a company Super Admin remains tenant-scoped.
 */
export function canAccessCompany(actor: PlatformActor, requestedCompanyId: string): boolean {
  if (!actor || actor.is_active !== true || !requestedCompanyId) return false;
  if (actor.is_platform_admin === true) return true;
  return actor.is_super_admin === true && actor.company_id === requestedCompanyId;
}
