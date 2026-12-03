import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function PlacementPercentageWidget() {
  const [data, setData] = useState(null);
  const [academicYear, setAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [placementType, setPlacementType] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadAnalytics() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (academicYear.trim()) params.set("academic_year", academicYear.trim());
      if (batch.trim()) params.set("batch", batch.trim());
      if (placementType) params.set("placement_type", placementType);
      if (startDate) params.set("start_date", startDate);
      if (endDate) params.set("end_date", endDate);
      const res = await customFetch.get(`/analytics/placement-percentage?${params.toString()}`);
      setData(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load placement percentage");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Placement Percentage</h2>
          <p className="text-xs text-slate-500">
            Authoritative rate: Confirmed Placed Students ÷ Placement-Eligible Active Students
          </p>
        </div>
        <button
          type="button"
          onClick={loadAnalytics}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
        >
          Apply Filters
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
        <input
          type="text"
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          placeholder="Academic Year (e.g. 2026-27)"
          aria-label="Academic Year"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        />
        <input
          type="text"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          placeholder="Batch (e.g. 2027)"
          aria-label="Batch"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        />
        <select
          value={placementType}
          onChange={(e) => setPlacementType(e.target.value)}
          aria-label="Placement Type"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        >
          {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          aria-label="Start Date"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          aria-label="End Date"
          className="border border-slate-300 rounded px-2.5 py-1.5"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Calculating placement percentage...</div>
      ) : !data || !data.has_data ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">
          0.00% — No eligible students found for the selected filters.
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-4">
            <div className="text-xs font-medium text-indigo-700">Placement Percentage</div>
            <div className="text-3xl font-extrabold text-indigo-900 mt-1">
              {data.formatted_percentage || formatPlacementPercentage(data.placement_percentage)}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4">
            <div className="text-xs font-medium text-slate-600">Eligible Students</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{data.eligible_students}</div>
          </div>
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
            <div className="text-xs font-medium text-emerald-700">Placed Students</div>
            <div className="text-2xl font-bold text-emerald-900 mt-1">{data.placed_students}</div>
          </div>
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
            <div className="text-xs font-medium text-amber-700">Not Placed</div>
            <div className="text-2xl font-bold text-amber-900 mt-1">{data.not_placed_students}</div>
          </div>
        </div>
      )}
    </div>
  );
}
