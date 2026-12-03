import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  formatPackageOrNA,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function TpoAnalyticsCommandCenter() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [academicYear, setAcademicYear] = useState(
    searchParams.get("academic_year") || "",
  );
  const [batch, setBatch] = useState(searchParams.get("batch") || "");
  const [placementType, setPlacementType] = useState(
    searchParams.get("placement_type") || "",
  );
  const [dreamClassification, setDreamClassification] = useState(
    searchParams.get("dream_classification") || "",
  );
  const [startDate, setStartDate] = useState(searchParams.get("start_date") || "");
  const [endDate, setEndDate] = useState(searchParams.get("end_date") || "");

  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  function buildParams() {
    const params = new URLSearchParams();
    if (academicYear.trim()) params.set("academic_year", academicYear.trim());
    if (batch.trim()) params.set("batch", batch.trim());
    if (placementType) params.set("placement_type", placementType);
    if (dreamClassification) params.set("dream_classification", dreamClassification);
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    return params;
  }

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const params = buildParams();
      setSearchParams(params, { replace: true });
      const { data } = await customFetch.get(
        `/analytics/tpo-dashboard?${params.toString()}`,
      );
      setDashboard(data?.data || null);
    } catch (err) {
      setError(
        err?.response?.data?.msg || "Unable to load institutional analytics overview.",
      );
    } finally {
      setLoading(false);
    }
  }

  function handleResetFilters() {
    setAcademicYear("");
    setBatch("");
    setPlacementType("");
    setDreamClassification("");
    setStartDate("");
    setEndDate("");
    setSearchParams(new URLSearchParams(), { replace: true });
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType, dreamClassification]);

  const s = dashboard?.summary || null;
  const offers = dashboard?.offers || {};
  const joining = dashboard?.joining || {};
  const verification = dashboard?.verification || {};

  return (
    <section
      aria-label="TPO Institutional Analytics Command Center"
      className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-white to-indigo-50/20 p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Institutional Placement Command Center (S9-09)
          </h2>
          <p className="text-xs text-slate-500">
            Unified KPIs, Offers, Joining, Verification &amp; Dream/Super Dream overview powered by S9-01 to S9-08.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {dashboard?.lastUpdatedAt && (
            <span className="text-[11px] text-slate-500">
              Last updated:{" "}
              {new Date(dashboard.lastUpdatedAt).toLocaleString("en-IN")}
            </span>
          )}
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            aria-label="Refresh analytics dashboard"
            className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </div>

      {/* Global Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
        <input
          type="text"
          aria-label="Filter by Academic Year"
          value={academicYear}
          onChange={(e) => setAcademicYear(e.target.value)}
          placeholder="Academic Year (2025-26)"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        />
        <input
          type="text"
          aria-label="Filter by Batch"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          placeholder="Batch (2026)"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        />
        <select
          aria-label="Filter by Placement Type"
          value={placementType}
          onChange={(e) => setPlacementType(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        >
          {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by Dream Classification"
          value={dreamClassification}
          onChange={(e) => setDreamClassification(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        >
          {DREAM_CLASSIFICATION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Date From"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        />
        <input
          type="date"
          aria-label="Date To"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={handleResetFilters}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Reset
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 animate-pulse">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-16 rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : !s ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No placement data available for the selected filters.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Primary 8 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            {[
              { label: "Eligible Students", value: s.eligibleStudents },
              { label: "Unique Placed", value: s.uniqueStudentsPlaced },
              {
                label: "Placement %",
                value: formatPlacementPercentage(s.placementPercentage),
              },
              { label: "Students w/ Offers", value: s.studentsWithOffers },
              { label: "Accepted Offers", value: s.acceptedOffers },
              { label: "Joined Students", value: s.joinedStudents },
              { label: "Verified Placements", value: s.verifiedPlacements },
              { label: "Avg Package", value: formatPackageOrNA(s.averagePackage) },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-slate-200 bg-white p-3 text-center shadow-2xs"
              >
                <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
                <div className="mt-1 text-base font-bold text-slate-900">{kpi.value}</div>
              </div>
            ))}
          </div>

          {/* Lifecycle Summary Row: Offers | Joining | Verification & Policy */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="font-semibold text-slate-800 mb-1">Offer Lifecycle (S8-04/S8-05)</div>
              <div className="text-slate-600">
                Total Offers: <strong>{offers.totalOffers}</strong> | Accepted:{" "}
                <strong>{offers.acceptedOffers}</strong> | Declined:{" "}
                <strong>{offers.declinedOffers}</strong> | Pending:{" "}
                <strong>{offers.pendingOffers}</strong>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="font-semibold text-slate-800 mb-1">Joining Status (S8-06)</div>
              <div className="text-slate-600">
                Joined: <strong>{joining.joinedStudents}</strong> | Expected:{" "}
                <strong>{joining.expectedJoining}</strong> | Not Joined:{" "}
                <strong>{joining.notJoinedStudents}</strong> | Pending:{" "}
                <strong>{joining.joiningPending}</strong>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="font-semibold text-slate-800 mb-1">
                Verification &amp; Policy (S8-07/S8-08/S8-10)
              </div>
              <div className="text-slate-600">
                Verified: <strong>{verification.verifiedPlacements}</strong> | Pending:{" "}
                <strong>{verification.pendingVerification}</strong> | Dream:{" "}
                <strong>{s.dreamPlacements}</strong> | Super Dream:{" "}
                <strong>{s.superDreamPlacements}</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
