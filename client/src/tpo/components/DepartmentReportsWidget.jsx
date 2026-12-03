import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  DEPARTMENT_SORT_OPTIONS,
  formatPackageOrNA,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function DepartmentReportsWidget() {
  const [departments, setDepartments] = useState([]);
  const [totals, setTotals] = useState(null);
  const [academicYear, setAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [placementType, setPlacementType] = useState("");
  const [sortBy, setSortBy] = useState("placement_percentage");
  const [selectedDept, setSelectedDept] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  function buildParams() {
    const params = new URLSearchParams();
    if (academicYear.trim()) params.set("academic_year", academicYear.trim());
    if (batch.trim()) params.set("batch", batch.trim());
    if (placementType) params.set("placement_type", placementType);
    if (sortBy) params.set("sort_by", sortBy);
    return params;
  }

  async function loadReport() {
    setLoading(true);
    setError("");
    try {
      const params = buildParams();
      const { data } = await customFetch.get(`/analytics/department-wise?${params.toString()}`);
      setDepartments(Array.isArray(data?.data?.departments) ? data.data.departments : []);
      setTotals(data?.data?.totals || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load department-wise report");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType, sortBy]);

  function handleExportCsv() {
    const params = buildParams();
    window.open(`/api/analytics/department-wise/export?${params.toString()}`, "_blank", "noreferrer");
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Department-wise Placement Report</h2>
          <p className="text-xs text-slate-500">
            Compare eligible vs placed students, offers, joining, verification, and packages across
            departments.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadReport}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
          >
            Apply Filters
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
        <input
          type="text"
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          placeholder="Academic Year (e.g. 2026-27)"
          aria-label="Department Report Academic Year"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        />
        <input
          type="text"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          placeholder="Batch (e.g. 2027)"
          aria-label="Department Report Batch"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        />
        <select
          value={placementType}
          onChange={(e) => setPlacementType(e.target.value)}
          aria-label="Department Report Placement Type"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        >
          {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="Sort Departments"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        >
          {DEPARTMENT_SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {totals && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-slate-500">Total Eligible</div>
            <div className="text-lg font-bold text-slate-900">{totals.eligible_students}</div>
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
            <div className="text-emerald-700">Total Placed</div>
            <div className="text-lg font-bold text-emerald-900">{totals.placed_students}</div>
          </div>
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3">
            <div className="text-indigo-700">Overall Placement %</div>
            <div className="text-lg font-bold text-indigo-900">
              {totals.formatted_percentage || formatPlacementPercentage(totals.placement_percentage)}
            </div>
          </div>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
            <div className="text-amber-700">Total Offers</div>
            <div className="text-lg font-bold text-amber-900">{totals.total_offers}</div>
          </div>
          <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
            <div className="text-blue-700">Joined Students</div>
            <div className="text-lg font-bold text-blue-900">{totals.joined_students}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading department-wise report...</div>
      ) : departments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
          No department data available for the selected filters.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="p-3">Department</th>
                <th className="p-3 text-right">Eligible</th>
                <th className="p-3 text-right">Placed</th>
                <th className="p-3 text-right">Placement %</th>
                <th className="p-3 text-right">Offers</th>
                <th className="p-3 text-right">Accepted</th>
                <th className="p-3 text-right">Joined</th>
                <th className="p-3 text-right">Verified</th>
                <th className="p-3 text-right">Avg Package</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {departments.map((d) => (
                <tr
                  key={d.department_id}
                  onClick={() => setSelectedDept(d)}
                  className="hover:bg-slate-50 cursor-pointer"
                >
                  <td className="p-3 font-semibold text-indigo-700">{d.department_name}</td>
                  <td className="p-3 text-right">{d.eligible_students}</td>
                  <td className="p-3 text-right font-semibold">{d.placed_students}</td>
                  <td className="p-3 text-right font-bold text-emerald-700">
                    {d.formatted_percentage || formatPlacementPercentage(d.placement_percentage)}
                  </td>
                  <td className="p-3 text-right">{d.total_offers}</td>
                  <td className="p-3 text-right">{d.accepted_offers}</td>
                  <td className="p-3 text-right">{d.joined_students}</td>
                  <td className="p-3 text-right">{d.verified_placements}</td>
                  <td className="p-3 text-right">{formatPackageOrNA(d.average_package)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedDept && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900">
              Department Breakdown — {selectedDept.department_name}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedDept(null)}
              className="text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-slate-700">
            <div>Students w/ Offers: {selectedDept.students_with_offers}</div>
            <div>Dream Placements: {selectedDept.dream_placements}</div>
            <div>Super Dream Placements: {selectedDept.super_dream_placements}</div>
            <div>Highest Package: {formatPackageOrNA(selectedDept.highest_package)}</div>
            <div>Lowest Package: {formatPackageOrNA(selectedDept.lowest_package)}</div>
            <div>Joining Pending: {selectedDept.joining_pending}</div>
            <div>Not Joined: {selectedDept.not_joined_students}</div>
            <div>Pending Verification: {selectedDept.pending_verification}</div>
          </div>
        </div>
      )}
    </div>
  );
}
