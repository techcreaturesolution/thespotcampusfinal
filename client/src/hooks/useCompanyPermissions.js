/**
 * S2-10 — Company Access and Permissions
 * useCompanyPermissions — React hook for client-side Company permission guards.
 *
 * IMPORTANT: These are UX-only guards. ALL security is enforced by the backend.
 * Never rely on this hook alone to protect sensitive data or operations.
 *
 * Usage:
 *   const perms = useCompanyPermissions(company, userRole, recruiterPermissions);
 *   if (perms.canEdit) { ... }
 */

import { useMemo } from "react";
import { computeCompanyPermissions } from "../utils/companyPermissions.js";

export function useCompanyPermissions(company, role, recruiterPermissions = []) {
  return useMemo(
    () => computeCompanyPermissions(company, role, recruiterPermissions),
    [company, role, recruiterPermissions],
  );
}

export default useCompanyPermissions;
