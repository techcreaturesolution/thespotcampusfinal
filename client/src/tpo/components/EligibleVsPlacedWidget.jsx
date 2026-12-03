import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function EligibleVsPlacedWidget() {
  const [data, setData] = useState(null);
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
    if (academicYear.trim()) params.set("academic_year", academicYear.trim());
    if (batch.trim()) params.set("batch", batch.trim());
    if (placementType) params.set("placement_type", placementType);
    if (dreamClassification) params.set("dream_classification", dreamClassification);
    return params;
  }

  async function loadReport() {
    setLoading(true);
    setError("");
    try {
      const params = buildParams();
      const res = await customFetch.get(
        `/analytics/eligible-vs-placed?${params.toString()}`,
      );
      setData(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load eligible vs placed analytics");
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
        `/analytics/eligible-vs-placed/drilldown?${params.toString()}`,
      );
      setDrilldown(res?.data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load eligible vs placed drill-down");
    } finally {
      setDrilldownLoading(false);
    }
  }

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType, dreamClassification]);

  function handleExportCsv() {
    const params = buildParams();
    window.open(
      `/api/analytics/eligible-vs-placed/export?${params.toString()}`,
      "_blank",
      "noreferrer",
    );
  }

  const s = data?.summary || null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Eligible vs Placed Analytics (S9-06)
          </h2>
          <p className="text-xs text-slate-500">
            Side-by-side comparison of authoritative Eligible Students vs Unique Placed Students &amp; Intersection.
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
          onClick={loadReport}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Apply Filters
        </button>
      </div>

      {/* KPI Cards */}
      {s && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "Eligible Students", value: s.eligibleStudents },
            { label: "Unique Placed", value: s.uniqueStudentsPlaced },
            { label: "Eligible & Placed", value: s.eligibleAndPlacedStudents },
            { label: "Eligible Not Placed", value: s.eligibleButNotPlaced },
            {
              label: "Placement %",
              value: formatPlacementPercentage(s.placementPercentage),
            },
            {
              label: "Outside Eligible",
              value: s.placedOutsideEligiblePopulation,
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-center"
            >
              <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
              <div className="mt-1 text-base font-bold text-slate-900">{kpi.value}</div>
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
          Loading eligible vs placed analytics...
        </div>
      ) : !s || s.eligibleStudents === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No eligible student population found for the selected filters.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Comparison Progress Bar */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 space-y-2 text-xs">
            <div className="flex justify-between font-semibold text-slate-700">
              <span>Eligible &amp; Placed vs Eligible Population</span>
              <span>
                {s.eligibleAndPlacedStudents} / {s.eligibleStudents} (
                {formatPlacementPercentage(s.placementPercentage)})
              </span>
            </div>
            <div className="h-3 w-full rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full"
                style={{ width: `${Math.min(100, s.placementPercentage)}%` }}
              />
            </div>
          </div>

          {/* Department Comparison Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Department</th>
                  <th className="px-3 py-2 text-right font-semibold">Eligible</th>
                  <th className="px-3 py-2 text-right font-semibold">Unique Placed</th>
                  <th className="px-3 py-2 text-right font-semibold">Eligible &amp; Placed</th>
                  <th className="px-3 py-2 text-right font-semibold">Not Placed</th>
                  <th className="px-3 py-2 text-right font-semibold">Placement %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.departmentWise || []).map((d) => (
                  <tr
                    key={d.id}
                    onClick={() =>
                      loadDrilldown({ department_id: d.id !== "UNASSIGNED" ? d.id : "" })
                    }
                    className="cursor-pointer hover:bg-indigo-50/40"
                  >
                    <td className="px-3 py-2 font-medium text-indigo-700">{d.name}</td>
                    <td className="px-3 py-2 text-right">{d.eligible_students}</td>
                    <td className="px-3 py-2 text-right">{d.placed_students}</td>
                    <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                      {d.eligible_and_placed}
                    </td>
                    <td className="px-3 py-2 text-right">{d.eligible_but_not_placed}</td>
                    <td className="px-3 py-2 text-right">
                      {formatPlacementPercentage(d.placement_percentage)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Historical Trend */}
          {Array.isArray(data.historicalTrend) && data.historicalTrend.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-3 text-xs">
              <div className="font-semibold text-slate-700 mb-2">
                Historical Eligible vs Placed Trend
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {data.historicalTrend.map((t) => (
                  <div key={t.id} className="rounded bg-slate-50 p-2 border border-slate-100">
                    <div className="font-semibold">{t.name}</div>
                    <div>
                      Eligible: {t.eligible_students} | Placed: {t.eligible_and_placed} (
                      {formatPlacementPercentage(t.placement_percentage)})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {drilldownLoading && (
        <div className="text-xs text-slate-500">Loading drill-down summary...</div>
      )}
      {drilldown && !drilldownLoading && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-3 text-xs flex items-center justify-between">
          <div>
            Drill-down: Eligible &amp; Placed ={" "}
            <strong>{drilldown.eligible_and_placed_student_ids?.length || 0}</strong> | Eligible Not
            Placed = <strong>{drilldown.eligible_not_placed_student_ids?.length || 0}</strong> |
            Outside Eligible ={" "}
            <strong>{drilldown.placed_outside_eligible_student_ids?.length || 0}</strong>
          </div>
          <button
            type="button"
            onClick={() => setDrilldown(null)}
            className="font-semibold text-slate-600 hover:text-slate-900"
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}
