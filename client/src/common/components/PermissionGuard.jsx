import React from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import Loading from "./Loading";
import { hasRequiredPermissions } from "../utils/roleUtils";

const PermissionGuard = ({
  requiredPermissions = [],
  userPermissions,
  isLoading = false,
  forbiddenTo = "/forbidden",
  children,
}) => {
  const outletContext = useOutletContext();
  if (isLoading || outletContext?.loading) {
    return <Loading />;
  }

  const effectivePermissions = userPermissions ?? outletContext?.permissions ?? [];
  if (!hasRequiredPermissions(effectivePermissions, requiredPermissions)) {
    return <Navigate to={forbiddenTo} replace />;
  }

  return children;
};

export default PermissionGuard;
