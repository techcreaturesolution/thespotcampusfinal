import React from "react";
import { Navigate, useOutletContext } from "react-router-dom";

const VALID_ROLES = ["Admin", "University", "College", "TPO", "Company", "Recruiter", "Student"];

const RoleGuard = ({ allowedRoles = VALID_ROLES, userRole, isLoading = false, redirectTo = "/sign-in", children }) => {
  const outletContext = useOutletContext();
  if (isLoading) {
    return null;
  }
  const effectiveRole = userRole ?? outletContext?.role ?? localStorage.getItem("role");
  if (!effectiveRole || !VALID_ROLES.includes(effectiveRole)) {
    return <Navigate to={redirectTo} replace />;
  }
  if (!allowedRoles.includes(effectiveRole)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
};

export default RoleGuard;
