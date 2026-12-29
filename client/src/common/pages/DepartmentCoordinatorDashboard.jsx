import React, { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import { PERMISSIONS } from "../utils/roleUtils";

export default function DepartmentCoordinatorDashboard({ permissions: propPerms, scope: propScope }) {
  const outlet = useOutletContext() || {};
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const [search, setSearch] = useState("");
  const [minCgpa, setMinCgpa] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  const permissions = propPerms || overview?.permissions || outlet.permissions || [];
  const scope = propScope || overview?.scope || outlet.scope || {};
  const permSet = useMemo(() => new Set(permissions), [permissions]);

  useEffect(() => {
    let active = true;
    customFetch
      .get("/rbac/department-coordinator/overview")
      .then(({ data }) => {
        if (active) setOverview(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const students = useMemo(() => overview?.students || [], [overview]);
  const drives = useMemo(() => overview?.drives || [], [overview]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (q) {
        const hay = `${s.student_name || ""} ${s.student_email || ""} ${s.branch_id?.branch_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (verifiedOnly && !s.isVerifiedByTPO) return false;
      if (minCgpa !== "" && Number(s.cgpa || 0) < Number(minCgpa)) return false;
      return true;
    });
  }, [students, search, verifiedOnly, minCgpa]);

  const branchSummary = useMemo(() => {
    const map = new Map();
    for (const s of students) {
      const name = s.branch_id?.branch_name || "Unassigned";
      const entry = map.get(name) || { branch: name, total: 0, verified: 0 };
      entry.total += 1;
      if (s.isVerifiedByTPO) entry.verified += 1;
      map.set(name, entry);
    }
    return [...map.values()];
  }, [students]);

  const tabs = [
    { id: "overview", label: "Overview", show: true },
    { id: "students", label: "Department Students", show: permSet.has(PERMISSIONS.DEPARTMENT_STUDENT_VIEW) },
    { id: "eligibility", label: "Eligibility Check", show: permSet.has(PERMISSIONS.DEPARTMENT_ELIGIBILITY_VIEW) },
    { id: "drives", label: "Drive Coordination", show: permSet.has(PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE) },
    { id: "reports", label: "Department Reports", show: permSet.has(PERMISSIONS.DEPARTMENT_REPORT_VIEW) },
  ].filter((t) => t.show);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="rounded-2xl border border-sky-100 bg-white p-6 shadow-sm">
        <span className="inline-block rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
          Department Placement Coordinator
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Department Placement Hub</h1>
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
            <>
              <span className="rounded bg-sky-50 px-2.5 py-1 font-semibold text-sky-700">
                Scoped Students: {overview.metrics.scopedStudents ?? 0}
              </span>
              <span className="rounded bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                Verified: {overview.metrics.verifiedStudents ?? 0}
              </span>
              <span className="rounded bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
                Drives: {overview.metrics.totalDrives ?? 0}
              </span>
            </>
          )}
        </div>

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                activeTab === tab.id
                  ? "bg-[#3730a3] text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {permSet.has(PERMISSIONS.DEPARTMENT_STUDENT_VIEW) && (
            <button
              type="button"
              onClick={() => setActiveTab("students")}
              className="rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300"
            >
              <h3 className="text-base font-bold text-slate-900">Department Students ({overview?.metrics?.scopedStudents ?? 0})</h3>
              <p className="mt-1 text-xs text-slate-500">View placement readiness &amp; verification status for your department.</p>
            </button>
          )}
          {permSet.has(PERMISSIONS.DEPARTMENT_ELIGIBILITY_VIEW) && (
            <button
              type="button"
              onClick={() => setActiveTab("eligibility")}
              className="rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300"
            >
              <h3 className="text-base font-bold text-slate-900">Department Eligibility Check</h3>
              <p className="mt-1 text-xs text-slate-500">Filter department students by CGPA and TPO verification.</p>
            </button>
          )}
          {permSet.has(PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE) && (
            <button
              type="button"
              onClick={() => setActiveTab("drives")}
              className="rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300"
            >
              <h3 className="text-base font-bold text-slate-900">Drive Coordination ({drives.length})</h3>
              <p className="mt-1 text-xs text-slate-500">Track upcoming &amp; ongoing placement drives for your college.</p>
            </button>
          )}
          {permSet.has(PERMISSIONS.DEPARTMENT_REPORT_VIEW) && (
            <button
              type="button"
              onClick={() => setActiveTab("reports")}
              className="rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300"
            >
              <h3 className="text-base font-bold text-slate-900">Department Reports</h3>
              <p className="mt-1 text-xs text-slate-500">Branch-wise student verification &amp; readiness summary.</p>
            </button>
          )}
        </div>
      )}

      {(activeTab === "students" || activeTab === "eligibility") && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">
              {activeTab === "eligibility" ? "Eligibility Check" : "Department Students"}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, branch..."
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              {activeTab === "eligibility" && (
                <>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="10"
                    value={minCgpa}
                    onChange={(e) => setMinCgpa(e.target.value)}
                    placeholder="Min CGPA"
                    className="w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={verifiedOnly}
                      onChange={(e) => setVerifiedOnly(e.target.checked)}
                    />
                    Verified Only
                  </label>
                </>
              )}
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-slate-500">Loading students...</p>
          ) : filteredStudents.length === 0 ? (
            <p className="text-xs text-slate-500">No students match the current criteria.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Branch / Degree</th>
                    <th className="py-2 pr-3">CGPA</th>
                    <th className="py-2">TPO Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((s) => (
                    <tr key={s._id}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">{s.student_name}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{s.student_email}</td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {s.branch_id?.branch_name || "—"} {s.degree_id?.degree_code ? `(${s.degree_id.degree_code})` : ""}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-700">{s.cgpa ?? "—"}</td>
                      <td className="py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            s.isVerifiedByTPO
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {s.isVerifiedByTPO ? "Verified" : "Pending"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "drives" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Placement Drives</h2>
            <Link to="/dashboard/career-calendar" className="text-xs font-bold text-[#3730a3] hover:underline">
              Open Career Calendar
            </Link>
          </div>
          {drives.length === 0 ? (
            <p className="text-xs text-slate-500">No placement drives found for your college.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {drives.map((d) => (
                <div key={d._id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{d.title}</h3>
                      <p className="text-xs text-slate-500">{d.company_id?.company_name || "Campus Drive"}</p>
                    </div>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                      {d.status}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">
                    <span>Mode: {d.mode || "—"}</span>
                    <span>Date: {d.start_date ? new Date(d.start_date).toLocaleDateString() : "TBD"}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "reports" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Branch-wise Readiness Summary</h2>
          {branchSummary.length === 0 ? (
            <p className="text-xs text-slate-500">No department report data available.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2 pr-3">Total Students</th>
                    <th className="py-2 pr-3">Verified</th>
                    <th className="py-2">Pending Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {branchSummary.map((row) => (
                    <tr key={row.branch}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">{row.branch}</td>
                      <td className="py-2.5 pr-3">{row.total}</td>
                      <td className="py-2.5 pr-3 text-emerald-700 font-semibold">{row.verified}</td>
                      <td className="py-2.5 text-amber-700 font-semibold">{row.total - row.verified}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
