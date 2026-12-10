import React from "react";
import { Navigate, useLocation, useOutletContext } from "react-router-dom";
import Loading from "./Loading";
import { normalizeRole } from "../utils/roleUtils";

const ProtectedRoute = ({ userRole, isLoading = false, redirectTo = "/sign-in", children }) => {
  const outletContext = useOutletContext();
  const location = useLocation();
  const effectiveLoading = isLoading || Boolean(outletContext?.loading);

  if (effectiveLoading) {
    return <Loading />;
  }

  // Never trust unverified localStorage role when authenticated server context exists
  const effectiveRole = userRole !== undefined ? userRole : outletContext?.role;
  if (!effectiveRole || !normalizeRole(effectiveRole)) {
    const target = `${location.pathname}${location.search || ""}`;
    const safeRedirect = target.startsWith("/dashboard")
      ? `${redirectTo}?redirect=${encodeURIComponent(target)}`
      : redirectTo;
    return <Navigate to={safeRedirect} replace />;
  }

  return children;
};

export default ProtectedRoute;
