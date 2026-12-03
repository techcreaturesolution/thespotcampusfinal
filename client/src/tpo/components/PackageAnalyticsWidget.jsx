import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  formatPackageOrNA,
  formatPlacementPercentage,
  PACKAGE_POPULATION_OPTIONS,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function PackageAnalyticsWidget() {
  const [data, setData] = useState(null);
  const [populationMode, setPopulationMode] = useState("FINAL_PLACEMENT");
  const [academicYear, setAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [placementType, setPlacementType] = useState("");
  const [dreamClassification, setDreamClassification] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [drilldown, setDrilldown] = useState(null);
  const [drilldownLoading, setDrilldownLoading] = useState(false);

  function buildParams() {
    const params = new URLSearchParams();
    params.set("population_mode", populationMode);
    if (academicYear.trim()) params.set("academic_year", academicYear.trim());
    if (batch.trim()) params.set("batch", batch.trim());
    if (placementType) params.set("placement_type", placementType);
    if (dreamClassification) params.set("dream_classification", dreamClassification);
    return params;
  }

  async function loadAnalytics() {
    setLoading(true);
    setError("");
    try {
      const params = buildParams();
      const res = await customFetch.get(`/analytics/package-analytics?${params.toString()}`);
      setData(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load package analytics");
    } finally {
      setLoading(false);
    }
  }

  async function loadDrilldown(extraFilters = {}) {
    setDrilldownLoading(true);
    try {
      const params = buildParams();
      Object.entries(extraFilters).forEach(([k, v]) => {
        if (v) params.set(k, v);
      });
      const res = await customFetch.get(
        `/analytics/package-analytics/drilldown?${params.toString()}`,
      );
      setDrilldown(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load package drill-down");
    } finally {
      setDrilldownLoading(false);
    }
  }

  useEffect(() => {
    loadAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [populationMode, placementType, dreamClassification]);

  function handleExportCsv() {
    const params = buildParams();
    window.open(
      `/api/analytics/package-analytics/export?${params.toString()}`,
      "_blank",
      "noreferrer",
    );
  }

  const summary = data?.summary || null;
  const currency = data?.currency || "INR";

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Package Analytics (S8-02 / S9-04)</h2>
          <p className="text-xs text-slate-500">
            Compensation distribution, average/median/highest/lowest CTC, components, and department/company breakdown.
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <select
          value={populationMode}
          onChange={(e) => setPopulationMode(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium"
        >
          {PACKAGE_POPULATION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          placeholder="Academic Year (e.g. 2026-27)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <input
          type="text"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          placeholder="Batch (e.g. 2027)"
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
          onClick={loadAnalytics}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Apply Filters
        </button>
      </div>

      {/* KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "Average Package", value: formatPackageOrNA(summary.averagePackage, currency) },
            { label: "Highest Package", value: formatPackageOrNA(summary.highestPackage, currency) },
            { label: "Lowest Package", value: formatPackageOrNA(summary.lowestPackage, currency) },
            { label: "Median Package", value: formatPackageOrNA(summary.medianPackage, currency) },
            { label: "Students w/ Package", value: summary.studentsWithPackage ?? 0 },
            { label: "Placed w/ Package", value: summary.placedStudentsWithPackage ?? 0 },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-center"
            >
              <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
              <div className="mt-1 text-sm font-bold text-slate-900">{kpi.value}</div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">
          Loading package analytics...
        </div>
      ) : !data || summary?.studentsWithPackage === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No valid package data found for the selected filters.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Package Distribution Chart */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-700">Package Distribution</div>
            <div className="space-y-1.5">
              {(data.distribution || []).map((band) => (
                <div key={band.key} className="flex items-center gap-3 text-xs">
                  <div className="w-24 shrink-0 font-medium text-slate-700">{band.range}</div>
                  <div className="flex-1 h-3 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full"
                      style={{ width: `${Math.min(100, band.percentage)}%` }}
                    />
                  </div>
                  <div className="w-28 text-right text-slate-600">
                    {band.student_count} ({formatPlacementPercentage(band.percentage)})
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Department & Company Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <div className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                Department-wise Packages
              </div>
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50/60 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Department</th>
                    <th className="px-3 py-2 text-right">Students</th>
                    <th className="px-3 py-2 text-right">Avg</th>
                    <th className="px-3 py-2 text-right">Highest</th>
                    <th className="px-3 py-2 text-right">Median</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data.departmentWise || []).map((d) => (
                    <tr
                      key={d.id}
                      onClick={() => loadDrilldown({ department_id: d.id !== "UNASSIGNED" ? d.id : "" })}
                      className="cursor-pointer hover:bg-indigo-50/40"
                    >
                      <td className="px-3 py-2 font-medium text-indigo-700">{d.name}</td>
                      <td className="px-3 py-2 text-right">{d.students_count}</td>
                      <td className="px-3 py-2 text-right">
                        {formatPackageOrNA(d.average_package, currency)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPackageOrNA(d.highest_package, currency)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPackageOrNA(d.median_package, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <div className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                Company-wise Packages
              </div>
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50/60 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Company</th>
                    <th className="px-3 py-2 text-right">Students</th>
                    <th className="px-3 py-2 text-right">Avg</th>
                    <th className="px-3 py-2 text-right">Highest</th>
                    <th className="px-3 py-2 text-right">Median</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data.companyWise || []).map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => loadDrilldown({ company_id: c.id })}
                      className="cursor-pointer hover:bg-indigo-50/40"
                    >
                      <td className="px-3 py-2 font-medium text-indigo-700">{c.name}</td>
                      <td className="px-3 py-2 text-right">{c.students_count}</td>
                      <td className="px-3 py-2 text-right">
                        {formatPackageOrNA(c.average_package, currency)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPackageOrNA(c.highest_package, currency)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {formatPackageOrNA(c.median_package, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historical Trend */}
          {Array.isArray(data.historicalTrend) && data.historicalTrend.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-3 text-xs">
              <div className="font-semibold text-slate-700 mb-2">Historical Package Trend</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {data.historicalTrend.map((t) => (
                  <div key={t.id} className="rounded bg-slate-50 p-2 border border-slate-100">
                    <div className="font-semibold">{t.name}</div>
                    <div>
                      Avg: {formatPackageOrNA(t.average_package, currency)} | High:{" "}
                      {formatPackageOrNA(t.highest_package, currency)} | Students:{" "}
                      {t.students_count}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Drill-down Panel */}
      {drilldownLoading && (
        <div className="text-xs text-slate-500">Loading package drill-down...</div>
      )}
      {drilldown && !drilldownLoading && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-bold text-slate-900">
              Package Drill-down ({drilldown.records?.length || 0} records)
            </div>
            <button
              type="button"
              onClick={() => setDrilldown(null)}
              className="font-semibold text-slate-600 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 bg-white rounded-lg border border-slate-200">
            {(drilldown.records || []).map((r) => (
              <div key={r.record_id} className="px-3 py-1.5 flex justify-between">
                <span>
                  {r.company_name} — {r.department_name} ({r.dream_classification})
                </span>
                <span className="font-semibold">
                  {formatPackageOrNA(r.total_ctc, r.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
