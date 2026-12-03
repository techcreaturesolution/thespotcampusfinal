import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function UniqueStudentsPlacedWidget() {
  const [data, setData] = useState(null);
  const [academicYear, setAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [placementType, setPlacementType] = useState("");
  const [dreamClassification, setDreamClassification] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  function buildParams() {
    const params = new URLSearchParams();
    if (academicYear.trim()) params.set("academic_year", academicYear.trim());
    if (batch.trim()) params.set("batch", batch.trim());
    if (placementType) params.set("placement_type", placementType);
    if (dreamClassification) params.set("dream_classification", dreamClassification);
    return params;
  }

  async function loadUniquePlaced() {
    setLoading(true);
    setError("");
    try {
      const params = buildParams();
      const res = await customFetch.get(
        `/analytics/unique-students-placed?${params.toString()}`,
      );
      setData(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load unique students placed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUniquePlaced();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType, dreamClassification]);

  function handleExportCsv() {
    const params = buildParams();
    window.open(
      `/api/analytics/unique-students-placed/export?${params.toString()}`,
      "_blank",
      "noreferrer",
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Unique Students Placed (S9-05)
          </h2>
          <p className="text-xs text-slate-500">
            Distinct confirmed placed students (deduplicated across multiple offers, drives &amp; records).
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <input
          type="text"
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          placeholder="Academic Year (e.g. 2025-26)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <input
          type="text"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          placeholder="Batch (e.g. 2026)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <select
          value={placementType}
          onChange={(e) => setPlacementType(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        >
          {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          value={dreamClassification}
          onChange={(e) => setDreamClassification(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        >
          {DREAM_CLASSIFICATION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={loadUniquePlaced}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Apply Filters
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">
          Loading unique students placed...
        </div>
      ) : !data ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No placement data found for the selected filters.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Primary KPI + Supporting Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-center">
              <div className="text-xs font-semibold text-emerald-800">
                Unique Students Placed
              </div>
              <div className="mt-1 text-3xl font-extrabold text-emerald-900">
                {data.uniqueStudentsPlaced ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-emerald-700">
                Verified &amp; Confirmed ({formatPlacementPercentage(data.placementPercentage)} of{" "}
                {data.eligibleStudents ?? 0} eligible)
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="text-xs font-medium text-slate-500">Placement Records</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {data.supportingMetrics?.totalPlacementRecords ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Verified: {data.supportingMetrics?.verifiedPlacements ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="text-xs font-medium text-slate-500">Accepted Offers (Students)</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {data.supportingMetrics?.studentsWithAcceptedOffers ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Total Offers: {data.supportingMetrics?.totalOffers ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="text-xs font-medium text-slate-500">Students Joined</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {data.supportingMetrics?.studentsJoined ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                Pending Verification: {data.supportingMetrics?.pendingVerificationPlacements ?? 0}
              </div>
            </div>
          </div>

          {data.uniqueStudentsPlaced === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-center text-xs text-slate-600">
              No placement data found for the selected filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="font-semibold text-slate-700 mb-2">By Department</div>
                <div className="space-y-1">
                  {(data.breakdown?.byDepartment || []).map((d) => (
                    <div key={d.department_id} className="flex justify-between">
                      <span>{d.department_name}</span>
                      <span className="font-bold">{d.unique_students_placed}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="font-semibold text-slate-700 mb-2">By Company</div>
                <div className="space-y-1">
                  {(data.breakdown?.byCompany || []).map((c) => (
                    <div key={c.company_id} className="flex justify-between">
                      <span>{c.company_name}</span>
                      <span className="font-bold">{c.unique_students_placed}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="font-semibold text-slate-700 mb-2">Historical Academic Year</div>
                <div className="space-y-1">
                  {(data.breakdown?.byAcademicYear || []).map((y) => (
                    <div key={y.academic_year} className="flex justify-between">
                      <span>{y.academic_year}</span>
                      <span className="font-bold">{y.unique_students_placed}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
