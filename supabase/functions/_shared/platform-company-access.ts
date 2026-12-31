export type PlatformActor = {
  id: string;
  company_id: string | null;
  is_active: boolean;
  is_platform_admin?: boolean;
  is_super_admin: boolean;
};

/**
 * Service-role Edge Functions bypass RLS. The caller must pass the result of a
 * permission check made with that caller's JWT; never infer cross-tenant access
 * from a client-supplied company ID.
 */
export function canAccessCompany(
  actor: PlatformActor,
  requestedCompanyId: string,
  hasCrossCompanyPermission = false,
): boolean {
  if (!actor || actor.is_active !== true || !requestedCompanyId) return false;
  // Legacy is_platform_admin is not an authorization grant: platform staff
  // must pass the granular DB permission check supplied by the caller.
  if (hasCrossCompanyPermission === true) return true;
  return actor.is_super_admin === true && actor.company_id === requestedCompanyId;
}
