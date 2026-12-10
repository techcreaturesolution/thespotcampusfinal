import React from "react";
import { Navigate, useLocation, useOutletContext } from "react-router-dom";
import Loading from "./Loading";
import {
  ALL_VALID_ROLES,
  hasAllowedRole,
  hasRequiredPermissions,
  normalizeRole,
} from "../utils/roleUtils";

const RoleGuard = ({
  allowedRoles = ALL_VALID_ROLES,
  requiredPermissions = [],
  userRole,
  userPermissions,
  isLoading = false,
  redirectTo = "/sign-in",
  forbiddenTo = "/forbidden",
  children,
}) => {
  const outletContext = useOutletContext();
  const location = useLocation();
  const effectiveLoading = isLoading || Boolean(outletContext?.loading);

  if (effectiveLoading) {
    return <Loading />;
  }

  // Strictly rely on verified server-backed context (or explicit test prop), never stale localStorage
  const effectiveRole = userRole !== undefined ? userRole : outletContext?.role;
  if (!effectiveRole || !normalizeRole(effectiveRole)) {
    const target = `${location.pathname}${location.search || ""}`;
    const safeRedirect = target.startsWith("/dashboard")
      ? `${redirectTo}?redirect=${encodeURIComponent(target)}`
      : redirectTo;
    return <Navigate to={safeRedirect} replace />;
  }

  if (!hasAllowedRole(effectiveRole, allowedRoles)) {
    return <Navigate to={forbiddenTo} replace />;
  }

  if (requiredPermissions.length > 0) {
    const effectivePermissions = userPermissions ?? outletContext?.permissions ?? [];
    if (!hasRequiredPermissions(effectivePermissions, requiredPermissions)) {
      return <Navigate to={forbiddenTo} replace />;
    }
  }

  return children;
};

export default RoleGuard;
