import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  formatPackageOrNA,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function PlacementTrendWidget() {
  const [data, setData] = useState(null);
  const [fromAcademicYear, setFromAcademicYear] = useState("");
  const [toAcademicYear, setToAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [placementType, setPlacementType] = useState("");
  const [dreamClassification, setDreamClassification] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  function buildParams() {
    const params = new URLSearchParams();
    if (fromAcademicYear.trim()) params.set("fromAcademicYear", fromAcademicYear.trim());
    if (toAcademicYear.trim()) params.set("toAcademicYear", toAcademicYear.trim());
    if (batch.trim()) params.set("batch", batch.trim());
    if (placementType) params.set("placement_type", placementType);
    if (dreamClassification) params.set("dream_classification", dreamClassification);
    return params;
  }

  async function loadTrends() {
    setLoading(true);
    setError("");
    try {
      const params = buildParams();
      const res = await customFetch.get(`/analytics/placement-trends?${params.toString()}`);
      setData(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load placement trend reports");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTrends();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType, dreamClassification]);

  function handleExportCsv() {
    const params = buildParams();
    window.open(
      `/api/analytics/placement-trends/export?${params.toString()}`,
      "_blank",
      "noreferrer",
    );
  }

  const summary = data?.summary || null;
  const years = Array.isArray(data?.years) ? data.years : [];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Placement Trend Reports (S9-07)
          </h2>
          <p className="text-xs text-slate-500">
            Multi-year historical trend across Placement %, Eligible vs Placed, Offers, Joining &amp; Package outcomes.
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
        <input
          type="text"
          value={fromAcademicYear}
          onChange={(e) => setFromAcademicYear(e.target.value)}
          placeholder="From Year (e.g. 2022-23)"
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        />
        <input
          type="text"
          value={toAcademicYear}
          onChange={(e) => setToAcademicYear(e.target.value)}
          placeholder="To Year (e.g. 2025-26)"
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
          onClick={loadTrends}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Apply Filters
        </button>
      </div>

      {/* Summary KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              label: "Overall Placement %",
              value: formatPlacementPercentage(summary.overallPlacementPercentage),
            },
            {
              label: `Current (${summary.currentAcademicYear || "N/A"})`,
              value:
                summary.currentPlacementPercentage !== null
                  ? formatPlacementPercentage(summary.currentPlacementPercentage)
                  : "N/A",
            },
            {
              label: `Previous (${summary.previousAcademicYear || "N/A"})`,
              value:
                summary.previousPlacementPercentage !== null
                  ? formatPlacementPercentage(summary.previousPlacementPercentage)
                  : "N/A",
            },
            {
              label: "YoY Change (pp)",
              value:
                summary.yoyChangePercentagePoints !== null
                  ? `${summary.yoyChangePercentagePoints > 0 ? "+" : ""}${summary.yoyChangePercentagePoints} pp`
                  : "N/A",
            },
            { label: "Total Eligible", value: summary.totalEligible },
            { label: "Total Eligible & Placed", value: summary.totalEligibleAndPlaced },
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
          Loading placement trend reports...
        </div>
      ) : years.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No historical placement records found for the selected filters.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Yearly Placement % Trend Bars */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 space-y-2">
            <div className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Academic Year vs Placement Percentage</span>
              <span className="capitalize text-indigo-700">
                Trend: {String(summary?.trendDirection || "insufficient_data").replace("_", " ")}
              </span>
            </div>
            <div className="space-y-1.5">
              {years.map((y) => (
                <div key={y.academicYear} className="flex items-center gap-3 text-xs">
                  <div className="w-20 shrink-0 font-semibold text-slate-700">
                    {y.academicYear}
                  </div>
                  <div className="flex-1 h-3 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full"
                      style={{ width: `${Math.min(100, y.placementPercentage)}%` }}
                    />
                  </div>
                  <div className="w-36 text-right text-slate-700">
                    {y.eligibleAndPlacedStudents}/{y.eligibleStudents} (
                    {formatPlacementPercentage(y.placementPercentage)})
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Yearly Detailed Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Academic Year</th>
                  <th className="px-3 py-2 text-right font-semibold">Eligible</th>
                  <th className="px-3 py-2 text-right font-semibold">Unique Placed</th>
                  <th className="px-3 py-2 text-right font-semibold">Eligible &amp; Placed</th>
                  <th className="px-3 py-2 text-right font-semibold">Placement %</th>
                  <th className="px-3 py-2 text-right font-semibold">Offers</th>
                  <th className="px-3 py-2 text-right font-semibold">Joined</th>
                  <th className="px-3 py-2 text-right font-semibold">Avg Package</th>
                  <th className="px-3 py-2 text-right font-semibold">Highest Package</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {years.map((y) => (
                  <tr key={y.academicYear} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-semibold text-slate-900">
                      {y.academicYear}
                    </td>
                    <td className="px-3 py-2 text-right">{y.eligibleStudents}</td>
                    <td className="px-3 py-2 text-right">{y.uniqueStudentsPlaced}</td>
                    <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                      {y.eligibleAndPlacedStudents}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatPlacementPercentage(y.placementPercentage)}
                    </td>
                    <td className="px-3 py-2 text-right">{y.totalOffers}</td>
                    <td className="px-3 py-2 text-right">{y.joinedStudents}</td>
                    <td className="px-3 py-2 text-right">
                      {formatPackageOrNA(y.averagePackage)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatPackageOrNA(y.highestPackage)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
