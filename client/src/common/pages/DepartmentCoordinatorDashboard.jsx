import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import { PERMISSIONS } from "../utils/roleUtils";

export default function DepartmentCoordinatorDashboard({ permissions: propPerms, scope: propScope }) {
  const outlet = useOutletContext() || {};
  const [overview, setOverview] = useState(null);

  const permissions = propPerms || overview?.permissions || outlet.permissions || [];
  const scope = propScope || overview?.scope || outlet.scope || {};
  const permSet = new Set(permissions);

  useEffect(() => {
    customFetch
      .get("/rbac/department-coordinator/overview")
      .then(({ data }) => setOverview(data))
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
        <span className="inline-block rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
          Department Placement Coordinator
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Department Placement Overview</h1>
        <p className="mt-1 text-sm text-slate-500">
          Scoped to your assigned college and department(s).
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
          <span className="rounded bg-slate-100 px-2.5 py-1">
            College: {scope.collegeId || "Not assigned"}
          </span>
          <span className="rounded bg-slate-100 px-2.5 py-1">
            Departments: {Array.isArray(scope.departmentIds) ? scope.departmentIds.length : 0}
          </span>
          {overview?.metrics && (
            <span className="rounded bg-sky-50 px-2.5 py-1 font-semibold text-sky-700">
              Scoped Students: {overview.metrics.scopedStudents ?? 0}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {permSet.has(PERMISSIONS.DEPARTMENT_STUDENT_VIEW) && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">Department Students</h3>
            <p className="mt-1 text-xs text-slate-500">View and verify placement readiness for your department.</p>
          </div>
        )}
        {permSet.has(PERMISSIONS.DEPARTMENT_ELIGIBILITY_VIEW) && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">Department Eligibility</h3>
            <p className="mt-1 text-xs text-slate-500">Inspect job eligibility status within your department.</p>
          </div>
        )}
        {permSet.has(PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE) && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">Drive Coordination</h3>
            <p className="mt-1 text-xs text-slate-500">Coordinate placement drives for assigned batches.</p>
          </div>
        )}
        {permSet.has(PERMISSIONS.DEPARTMENT_REPORT_VIEW) && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="text-base font-bold text-slate-900">Department Reports</h3>
            <p className="mt-1 text-xs text-slate-500">Track department placement analytics and offer conversion.</p>
          </div>
        )}
      </div>
    </div>
  );
}
