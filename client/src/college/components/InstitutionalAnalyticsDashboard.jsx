import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import {
  COMPANY_SORT_OPTIONS,
  DEPARTMENT_SORT_OPTIONS,
  DREAM_CLASSIFICATION_OPTIONS,
  formatPackageOrNA,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
  VERIFICATION_STATUS_OPTIONS,
} from "../../utils/placementAnalytics";

export default function InstitutionalAnalyticsDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState({
    academic_year: searchParams.get("academic_year") || "",
    batch: searchParams.get("batch") || "",
    department_id: searchParams.get("department_id") || "",
    course_id: searchParams.get("course_id") || "",
    company_id: searchParams.get("company_id") || "",
    placement_drive_id: searchParams.get("placement_drive_id") || "",
    job_id: searchParams.get("job_id") || "",
    placement_type: searchParams.get("placement_type") || "",
    dream_classification: searchParams.get("dream_classification") || "",
    verification_status: searchParams.get("verification_status") || "",
    start_date: searchParams.get("start_date") || "",
    end_date: searchParams.get("end_date") || "",
  });
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  // Search & ranking state for tables
  const [deptSearch, setDeptSearch] = useState("");
  const [deptSort, setDeptSort] = useState("placement_percentage");
  const [companySearch, setCompanySearch] = useState("");
  const [companySort, setCompanySort] = useState("placed_students");

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");

  function updateFilter(key, val) {
    setFilters((prev) => ({ ...prev, [key]: val }));
  }

  function buildParams(source = filters) {
    const params = new URLSearchParams();
    Object.entries(source).forEach(([k, v]) => {
      if (v !== null && v !== undefined && String(v).trim() !== "") {
        params.set(k, String(v).trim());
      }
    });
    return params;
  }

  async function loadInstitutionalAnalytics(overrideFilters = null) {
    setLoading(true);
    setError("");
    try {
      const params = buildParams(overrideFilters || filters);
      setSearchParams(params, { replace: true });
      const res = await customFetch.get(
        `/analytics/institutional-dashboard?${params.toString()}`,
      );
      setData(res?.data?.data || null);
    } catch (err) {
      setError(
        err?.response?.data?.msg ||
          "Unable to load institutional placement analytics.",
      );
    } finally {
      setLoading(false);
    }
  }

  function handleResetFilters() {
    const empty = {
      academic_year: "",
      batch: "",
      department_id: "",
      course_id: "",
      company_id: "",
      placement_drive_id: "",
      job_id: "",
      placement_type: "",
      dream_classification: "",
      verification_status: "",
      start_date: "",
      end_date: "",
    };
    setFilters(empty);
    loadInstitutionalAnalytics(empty);
  }

  async function handleExport(format) {
    if (exporting) return;
    setExporting(true);
    setExportMessage("");
    setError("");
    try {
      const params = buildParams();
      params.set("reportType", "institutionalDashboard");
      params.set("format", format);
      const response = await customFetch.get(
        `/analytics/export?${params.toString()}`,
        { responseType: "blob" },
      );
      const disposition = response?.headers?.["content-disposition"] || "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const filename = match?.[1] || `institutional-placement-report.${format}`;
      const blob = new Blob([response.data]);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.setAttribute("download", filename);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setExportMessage(`Exported ${filename} successfully.`);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to export institutional report");
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    loadInstitutionalAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.placement_type, filters.dream_classification, filters.verification_status]);

  const sortedDepartments = useMemo(() => {
    const list = Array.isArray(data?.departments) ? [...data.departments] : [];
    const q = deptSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter((d) => String(d.department_name || "").toLowerCase().includes(q))
      : list;
    filtered.sort((a, b) => {
      if (deptSort === "department_name") {
        return String(a.department_name).localeCompare(String(b.department_name));
      }
      return (b[deptSort] || 0) - (a[deptSort] || 0);
    });
    return filtered;
  }, [data?.departments, deptSearch, deptSort]);

  const sortedCompanies = useMemo(() => {
    const list = Array.isArray(data?.companies) ? [...data.companies] : [];
    const q = companySearch.trim().toLowerCase();
    const filtered = q
      ? list.filter((c) => String(c.company_name || "").toLowerCase().includes(q))
      : list;
    filtered.sort((a, b) => {
      if (companySort === "company_name") {
        return String(a.company_name).localeCompare(String(b.company_name));
      }
      return (b[companySort] || 0) - (a[companySort] || 0);
    });
    return filtered;
  }, [data?.companies, companySearch, companySort]);

  const s = data?.summary || null;
  const exec = data?.executiveSummary || null;
  const evp = data?.eligibleVsPlaced?.summary || null;
  const funnel = data?.recruitmentFunnel || {};
  const pkgSummary = data?.packages?.summary || {};
  const pkgDistribution = data?.packages?.distribution || [];
  const trends = data?.trends || [];
  const trendSummary = data?.trendSummary || {};
  const offers = data?.offers || {};
  const joining = data?.joining || {};
  const verification = data?.verification || {};
  const dreamCompanies = data?.dreamCompanies || {};

  return (
    <section
      aria-label="Institutional Placement Analytics Dashboard"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6"
    >
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Institutional Placement Analytics (S9-10)
          </h2>
          <p className="text-xs text-slate-500">
            Executive view of placement performance, Eligible vs Placed, departments, companies, packages, lifecycle &amp; trends.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data?.lastUpdatedAt && (
            <span className="text-[11px] text-slate-500">
              Last updated: {new Date(data.lastUpdatedAt).toLocaleString("en-IN")}
            </span>
          )}
          <button
            type="button"
            onClick={() => loadInstitutionalAnalytics()}
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport("csv")}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Export CSV
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport("xlsx")}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Export Excel
          </button>
        </div>
      </div>

      {/* Global Filters */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          <input
            type="text"
            aria-label="Academic Year"
            value={filters.academic_year}
            onChange={(e) => updateFilter("academic_year", e.target.value)}
            placeholder="Academic Year (2025-26)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            aria-label="Batch"
            value={filters.batch}
            onChange={(e) => updateFilter("batch", e.target.value)}
            placeholder="Batch (2026)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <select
            aria-label="Placement Type"
            value={filters.placement_type}
            onChange={(e) => updateFilter("placement_type", e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          >
            {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Dream Classification"
            value={filters.dream_classification}
            onChange={(e) => updateFilter("dream_classification", e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          >
            {DREAM_CLASSIFICATION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Verification Status"
            value={filters.verification_status}
            onChange={(e) => updateFilter("verification_status", e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          >
            {VERIFICATION_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => loadInstitutionalAnalytics()}
              className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={handleResetFilters}
              className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Reset
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowMoreFilters((v) => !v)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
          >
            {showMoreFilters ? "Less Filters" : "More Filters"}
          </button>
        </div>

        {showMoreFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-100">
            <input
              type="text"
              value={filters.department_id}
              onChange={(e) => updateFilter("department_id", e.target.value)}
              placeholder="Department ID"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={filters.course_id}
              onChange={(e) => updateFilter("course_id", e.target.value)}
              placeholder="Course ID"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={filters.company_id}
              onChange={(e) => updateFilter("company_id", e.target.value)}
              placeholder="Company ID"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={filters.placement_drive_id}
              onChange={(e) => updateFilter("placement_drive_id", e.target.value)}
              placeholder="Placement Drive ID"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={filters.job_id}
              onChange={(e) => updateFilter("job_id", e.target.value)}
              placeholder="Job / Internship ID"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
            />
            <div className="flex gap-1.5">
              <input
                type="date"
                aria-label="Start Date"
                value={filters.start_date}
                onChange={(e) => updateFilter("start_date", e.target.value)}
                className="w-1/2 rounded-lg border border-slate-200 px-2 py-2 text-xs"
              />
              <input
                type="date"
                aria-label="End Date"
                value={filters.end_date}
                onChange={(e) => updateFilter("end_date", e.target.value)}
                className="w-1/2 rounded-lg border border-slate-200 px-2 py-2 text-xs"
              />
            </div>
          </div>
        )}
      </div>

      {exportMessage && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {exportMessage}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadInstitutionalAnalytics()}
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
          No placement data is available for the selected academic year and filters.
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. 8 Executive KPIs */}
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
                className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-center"
              >
                <div className="text-[11px] font-medium text-slate-500">{kpi.label}</div>
                <div className="mt-1 text-base font-bold text-slate-900">{kpi.value}</div>
              </div>
            ))}
          </div>

          {/* 2. Executive Summary + Eligible vs Placed (B3) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="font-bold text-slate-800">Executive Summary</div>
              <div>
                Best Department:{" "}
                <strong>
                  {exec?.bestPerformingDepartment
                    ? `${exec.bestPerformingDepartment.department_name} (${formatPlacementPercentage(exec.bestPerformingDepartment.placement_percentage)})`
                    : "N/A"}
                </strong>
              </div>
              <div>
                Top Recruiting Company:{" "}
                <strong>
                  {exec?.topRecruitingCompany
                    ? `${exec.topRecruitingCompany.company_name} (${exec.topRecruitingCompany.placed_students} placed)`
                    : "N/A"}
                </strong>
              </div>
              <div>
                YoY Change:{" "}
                <strong>
                  {trendSummary.yoyChangePercentagePoints !== null &&
                  trendSummary.yoyChangePercentagePoints !== undefined
                    ? `${trendSummary.yoyChangePercentagePoints > 0 ? "+" : ""}${trendSummary.yoyChangePercentagePoints} percentage points (${trendSummary.trendDirection})`
                    : "N/A"}
                </strong>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="font-bold text-slate-800">
                Eligible vs Placed Comparison (S9-06)
              </div>
              {evp ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div>Eligible: <strong>{evp.eligibleStudents}</strong></div>
                    <div>Unique Placed: <strong>{evp.uniqueStudentsPlaced}</strong></div>
                    <div>Eligible &amp; Placed: <strong>{evp.eligibleAndPlacedStudents}</strong></div>
                    <div>Not Placed: <strong>{evp.eligibleButNotPlaced}</strong></div>
                    <div>Outside Eligible: <strong>{evp.placedOutsideEligiblePopulation}</strong></div>
                    <div>Placement %: <strong>{formatPlacementPercentage(evp.placementPercentage)}</strong></div>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${Math.min(100, evp.placementPercentage || 0)}%` }}
                    />
                  </div>
                </>
              ) : (
                <div className="text-slate-500">No eligibility comparison data available.</div>
              )}
            </div>
          </div>

          {/* 3. Recruitment Funnel + Dream/Super Dream (B9) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="font-bold text-slate-800">Institutional Recruitment Funnel</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  ["Applications", funnel.applications ?? 0],
                  ["Eligible", funnel.eligible ?? 0],
                  ["Participated", funnel.participated ?? 0],
                  ["Selected", funnel.selected ?? 0],
                  ["Offers", funnel.offers ?? 0],
                  ["Accepted", funnel.accepted ?? 0],
                  ["Joined", funnel.joined ?? 0],
                  ["Placed", funnel.placed ?? 0],
                ].map(([label, val], idx, arr) => (
                  <React.Fragment key={label}>
                    <span className="rounded bg-slate-100 px-2 py-1">
                      {label}: <strong>{val}</strong>
                    </span>
                    {idx < arr.length - 1 && <span className="text-slate-400">→</span>}
                  </React.Fragment>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="font-bold text-slate-800">
                Dream &amp; Super Dream Outcomes (S8-07/S8-08)
              </div>
              <div>Normal Placements: <strong>{dreamCompanies.normalPlacements ?? 0}</strong></div>
              <div>Dream Placements: <strong>{dreamCompanies.dreamPlacements ?? 0}</strong></div>
              <div>Super Dream Placements: <strong>{dreamCompanies.superDreamPlacements ?? 0}</strong></div>
            </div>
          </div>

          {/* 4. Offer Lifecycle (B10), Joining Status (B11), Verification (B12) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-xl border border-slate-200 p-4 space-y-1">
              <div className="font-bold text-slate-800">Offer Lifecycle (S8-04/S8-05)</div>
              <div>Total Offers: <strong>{offers.totalOffers ?? 0}</strong></div>
              <div>Students With Offers: <strong>{offers.studentsWithOffers ?? 0}</strong></div>
              <div>Accepted Offers: <strong>{offers.acceptedOffers ?? 0}</strong> (Students: <strong>{offers.studentsWithAcceptedOffers ?? 0}</strong>)</div>
              <div>Declined: <strong>{offers.declinedOffers ?? 0}</strong> | Pending: <strong>{offers.pendingOffers ?? 0}</strong></div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 space-y-1">
              <div className="font-bold text-slate-800">Joining Status (S8-06)</div>
              <div>Joined Students: <strong>{joining.joinedStudents ?? 0}</strong></div>
              <div>Expected Joining: <strong>{joining.expectedJoining ?? 0}</strong></div>
              <div>Not Joined: <strong>{joining.notJoinedStudents ?? 0}</strong></div>
              <div>Pending: <strong>{joining.joiningPending ?? 0}</strong> | Deferred: <strong>{joining.deferredJoining ?? 0}</strong></div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 space-y-1">
              <div className="font-bold text-slate-800">Placement Verification (S8-10)</div>
              <div>Verified Placements: <strong>{verification.verifiedPlacements ?? 0}</strong></div>
              <div>Pending Verification: <strong>{verification.pendingVerification ?? 0}</strong></div>
              <div>Requires Correction: <strong>{verification.requiresCorrection ?? 0}</strong></div>
              <div>Revoked Placements: <strong>{verification.revokedPlacements ?? 0}</strong></div>
            </div>
          </div>

          {/* 5. Package Analytics & Distribution (B5 & B6) */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap justify-between gap-2">
              <div className="font-bold text-slate-800">
                Package Analytics &amp; Distribution (S9-04)
              </div>
              <div className="text-slate-600">
                Avg: <strong>{formatPackageOrNA(pkgSummary.averagePackage)}</strong> | Median:{" "}
                <strong>{formatPackageOrNA(pkgSummary.medianPackage)}</strong> | Highest:{" "}
                <strong>{formatPackageOrNA(pkgSummary.highestPackage)}</strong> | Lowest:{" "}
                <strong>{formatPackageOrNA(pkgSummary.lowestPackage)}</strong> | Students w/ Pkg:{" "}
                <strong>{pkgSummary.studentsWithPackage ?? 0}</strong> | Placed w/ Pkg:{" "}
                <strong>{pkgSummary.placedStudentsWithPackage ?? 0}</strong>
              </div>
            </div>
            {pkgDistribution.length === 0 ? (
              <div className="text-slate-500">No package distribution data available.</div>
            ) : (
              <div className="space-y-1.5">
                {pkgDistribution.map((band) => (
                  <div key={band.key} className="flex items-center gap-3">
                    <div className="w-24 shrink-0 font-medium text-slate-700">{band.range}</div>
                    <div className="flex-1 h-2.5 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 rounded-full"
                        style={{ width: `${Math.min(100, band.percentage || 0)}%` }}
                      />
                    </div>
                    <div className="w-28 text-right text-slate-600">
                      {band.student_count} ({formatPlacementPercentage(band.percentage)})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 6. Enhanced Department Performance Table + Search & Ranking (B13 & B14) */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">
                Department Performance &amp; Ranking (S9-02)
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={deptSearch}
                  onChange={(e) => setDeptSearch(e.target.value)}
                  placeholder="Search department..."
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs"
                />
                <select
                  value={deptSort}
                  onChange={(e) => setDeptSort(e.target.value)}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs"
                >
                  {DEPARTMENT_SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {sortedDepartments.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                No department placement data available for the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50/60 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Department</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Eligible</th>
                      <th className="px-3 py-2 text-right">Placed</th>
                      <th className="px-3 py-2 text-right">Placement %</th>
                      <th className="px-3 py-2 text-right">Students w/ Offers</th>
                      <th className="px-3 py-2 text-right">Offers</th>
                      <th className="px-3 py-2 text-right">Accepted</th>
                      <th className="px-3 py-2 text-right">Joined</th>
                      <th className="px-3 py-2 text-right">Verified</th>
                      <th className="px-3 py-2 text-right">Avg Pkg</th>
                      <th className="px-3 py-2 text-right">High Pkg</th>
                      <th className="px-3 py-2 text-right">Low Pkg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedDepartments.map((d) => (
                      <tr key={d.department_id}>
                        <td className="px-3 py-2 font-medium text-slate-900">{d.department_name}</td>
                        <td className="px-3 py-2 text-right">{d.total_students}</td>
                        <td className="px-3 py-2 text-right">{d.eligible_students}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-700">{d.placed_students}</td>
                        <td className="px-3 py-2 text-right">{d.formatted_percentage}</td>
                        <td className="px-3 py-2 text-right">{d.students_with_offers}</td>
                        <td className="px-3 py-2 text-right">{d.total_offers}</td>
                        <td className="px-3 py-2 text-right">{d.accepted_offers}</td>
                        <td className="px-3 py-2 text-right">{d.joined_students}</td>
                        <td className="px-3 py-2 text-right">{d.verified_placements}</td>
                        <td className="px-3 py-2 text-right">{formatPackageOrNA(d.average_package)}</td>
                        <td className="px-3 py-2 text-right">{formatPackageOrNA(d.highest_package)}</td>
                        <td className="px-3 py-2 text-right">{formatPackageOrNA(d.lowest_package)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 7. Company Recruitment Table + Search & Sort (B4) */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800">
                Company Recruitment Overview (S9-03)
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={companySearch}
                  onChange={(e) => setCompanySearch(e.target.value)}
                  placeholder="Search company..."
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs"
                />
                <select
                  value={companySort}
                  onChange={(e) => setCompanySort(e.target.value)}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs"
                >
                  {COMPANY_SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {sortedCompanies.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                No company recruitment data available for the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50/60 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Company</th>
                      <th className="px-3 py-2 text-right">Applicants</th>
                      <th className="px-3 py-2 text-right">Eligible</th>
                      <th className="px-3 py-2 text-right">Participated</th>
                      <th className="px-3 py-2 text-right">Selected</th>
                      <th className="px-3 py-2 text-right">Offers</th>
                      <th className="px-3 py-2 text-right">Students w/ Offers</th>
                      <th className="px-3 py-2 text-right">Accepted</th>
                      <th className="px-3 py-2 text-right">Joined</th>
                      <th className="px-3 py-2 text-right">Placed</th>
                      <th className="px-3 py-2 text-right">Conversion %</th>
                      <th className="px-3 py-2 text-right">Avg Pkg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedCompanies.map((c) => (
                      <tr key={c.company_id}>
                        <td className="px-3 py-2 font-medium text-slate-900">{c.company_name}</td>
                        <td className="px-3 py-2 text-right">{c.applicants}</td>
                        <td className="px-3 py-2 text-right">{c.eligible_students}</td>
                        <td className="px-3 py-2 text-right">{c.participated_students}</td>
                        <td className="px-3 py-2 text-right">{c.selected_students}</td>
                        <td className="px-3 py-2 text-right">{c.offers}</td>
                        <td className="px-3 py-2 text-right">{c.students_with_offers}</td>
                        <td className="px-3 py-2 text-right">{c.accepted_students}</td>
                        <td className="px-3 py-2 text-right">{c.joined_students}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-700">{c.placed_students}</td>
                        <td className="px-3 py-2 text-right">{formatPlacementPercentage(c.application_to_placement_percentage)}</td>
                        <td className="px-3 py-2 text-right">{formatPackageOrNA(c.average_package)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 8. Historical Placement Trends (B7 & B8) */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold text-slate-800">
                Historical Placement Trends (S9-07)
              </div>
              <div className="text-slate-600">
                Overall:{" "}
                <strong>{formatPlacementPercentage(trendSummary.overallPlacementPercentage)}</strong>
                {trendSummary.yoyChangePercentagePoints !== null &&
                  trendSummary.yoyChangePercentagePoints !== undefined && (
                    <span className="ml-2">
                      | YoY: <strong>{trendSummary.yoyChangePercentagePoints > 0 ? "+" : ""}{trendSummary.yoyChangePercentagePoints} percentage points</strong>
                    </span>
                  )}
              </div>
            </div>
            {trends.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                No historical placement trends available for the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50/60 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Academic Year</th>
                      <th className="px-3 py-2 text-right">Eligible</th>
                      <th className="px-3 py-2 text-right">Unique Placed</th>
                      <th className="px-3 py-2 text-right">Eligible &amp; Placed</th>
                      <th className="px-3 py-2 text-right">Placement %</th>
                      <th className="px-3 py-2 text-right">Offers</th>
                      <th className="px-3 py-2 text-right">Accepted</th>
                      <th className="px-3 py-2 text-right">Joined</th>
                      <th className="px-3 py-2 text-right">Verified</th>
                      <th className="px-3 py-2 text-right">Avg Pkg</th>
                      <th className="px-3 py-2 text-right">High Pkg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trends.map((y) => (
                      <tr key={y.academicYear}>
                        <td className="px-3 py-2 font-semibold text-slate-900">{y.academicYear}</td>
                        <td className="px-3 py-2 text-right">{y.eligibleStudents}</td>
                        <td className="px-3 py-2 text-right">{y.uniqueStudentsPlaced}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-700">{y.eligibleAndPlacedStudents}</td>
                        <td className="px-3 py-2 text-right">{formatPlacementPercentage(y.placementPercentage)}</td>
                        <td className="px-3 py-2 text-right">{y.totalOffers}</td>
                        <td className="px-3 py-2 text-right">{y.acceptedOffers}</td>
                        <td className="px-3 py-2 text-right">{y.joinedStudents}</td>
                        <td className="px-3 py-2 text-right">{y.verifiedPlacements}</td>
                        <td className="px-3 py-2 text-right">{formatPackageOrNA(y.averagePackage)}</td>
                        <td className="px-3 py-2 text-right">{formatPackageOrNA(y.highestPackage)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
