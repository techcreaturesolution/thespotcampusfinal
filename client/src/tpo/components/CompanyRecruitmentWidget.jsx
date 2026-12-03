import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import {
  COMPANY_RECRUITMENT_FUNNEL_STEPS,
  COMPANY_SORT_OPTIONS,
  formatPackageOrNA,
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../../utils/placementAnalytics";

export default function CompanyRecruitmentWidget() {
  const [companies, setCompanies] = useState([]);
  const [summary, setSummary] = useState(null);
  const [academicYear, setAcademicYear] = useState("");
  const [batch, setBatch] = useState("");
  const [placementType, setPlacementType] = useState("");
  const [sortBy, setSortBy] = useState("placed_students");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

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
      const { data } = await customFetch.get(
        `/analytics/company-wise-recruitment?${params.toString()}`,
      );
      setCompanies(Array.isArray(data?.data?.companies) ? data.data.companies : []);
      setSummary(data?.data?.summary || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load company-wise recruitment report");
    } finally {
      setLoading(false);
    }
  }

  async function loadCompanyDetail(companyId) {
    setDetailLoading(true);
    try {
      const params = buildParams();
      const { data } = await customFetch.get(
        `/analytics/company-wise-recruitment/${companyId}?${params.toString()}`,
      );
      setDetail(data?.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load company recruitment details");
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placementType, sortBy]);

  function handleExportCsv() {
    const params = buildParams();
    window.open(
      `/api/analytics/company-wise-recruitment/export?${params.toString()}`,
      "_blank",
      "noreferrer",
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Company-wise Recruitment Analytics
          </h2>
          <p className="text-xs text-slate-500">
            Full funnel across Applications, Eligibility, Participation, Rounds, Offers, Joining &amp; Confirmed Placements.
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
          {PLACEMENT_ANALYTICS_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
        >
          {COMPANY_SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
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

      {/* Top KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: "Total Companies", value: summary.companies },
            { label: "Applicants", value: summary.applicants },
            { label: "Selected", value: summary.selected_students },
            { label: "Offers", value: summary.offers },
            { label: "Accepted", value: summary.accepted_students },
            { label: "Joined", value: summary.joined_students },
            { label: "Placed", value: summary.placed_students },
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

      {/* Overall Recruitment Funnel */}
      {summary && (
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
          <div className="text-xs font-semibold text-slate-700 mb-2">Recruitment Funnel</div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {COMPANY_RECRUITMENT_FUNNEL_STEPS.map((step, idx) => (
              <React.Fragment key={step.key}>
                <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                  <span className="text-slate-500">{step.label}: </span>
                  <span className="font-bold text-slate-900">{summary[step.key] ?? 0}</span>
                </div>
                {idx < COMPANY_RECRUITMENT_FUNNEL_STEPS.length - 1 && (
                  <span className="text-slate-400">→</span>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">
          Loading company-wise recruitment report...
        </div>
      ) : companies.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500">
          No company recruitment records found for the selected filters.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Company</th>
                <th className="px-3 py-2 text-right font-semibold">Applicants</th>
                <th className="px-3 py-2 text-right font-semibold">Eligible</th>
                <th className="px-3 py-2 text-right font-semibold">Participated</th>
                <th className="px-3 py-2 text-right font-semibold">Selected</th>
                <th className="px-3 py-2 text-right font-semibold">Offers</th>
                <th className="px-3 py-2 text-right font-semibold">Accepted</th>
                <th className="px-3 py-2 text-right font-semibold">Joined</th>
                <th className="px-3 py-2 text-right font-semibold">Placed</th>
                <th className="px-3 py-2 text-right font-semibold">Conversion %</th>
                <th className="px-3 py-2 text-right font-semibold">Avg Package</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => (
                <tr
                  key={c.company_id}
                  onClick={() => loadCompanyDetail(c.company_id)}
                  className="cursor-pointer hover:bg-indigo-50/40"
                >
                  <td className="px-3 py-2 font-medium text-indigo-700">
                    {c.company_name}
                    {c.dream_classification && c.dream_classification !== "NORMAL" && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        {c.dream_classification}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">{c.applicants}</td>
                  <td className="px-3 py-2 text-right">{c.eligible_students}</td>
                  <td className="px-3 py-2 text-right">{c.participated_students}</td>
                  <td className="px-3 py-2 text-right">{c.selected_students}</td>
                  <td className="px-3 py-2 text-right">{c.offers}</td>
                  <td className="px-3 py-2 text-right">{c.accepted_students}</td>
                  <td className="px-3 py-2 text-right">{c.joined_students}</td>
                  <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                    {c.placed_students}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatPlacementPercentage(c.application_to_placement_percentage)}
                  </td>
                  <td className="px-3 py-2 text-right">{formatPackageOrNA(c.average_package)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Company Detail Drill-down */}
      {detailLoading && (
        <div className="text-xs text-slate-500">Loading company drill-down...</div>
      )}
      {detail && !detailLoading && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {detail.company?.company_name} — Detailed Recruitment Breakdown
              </h3>
              <p className="text-[11px] text-slate-500">
                Classification: {detail.company?.dream_classification} | Jobs:{" "}
                {detail.company?.jobs_count} | Drives: {detail.company?.drives_count}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg bg-white p-3 border border-slate-200">
              <div className="font-semibold text-slate-700 mb-1">Offers &amp; Joining</div>
              <div>Offers: {detail.company?.offers} (Accepted: {detail.company?.accepted_offers}, Declined: {detail.company?.declined_offers}, Pending: {detail.company?.pending_offers})</div>
              <div>Joining: Expected {detail.company?.expected_joining}, Joined {detail.company?.joined_students}, Not Joined {detail.company?.not_joined_students}, Deferred {detail.company?.deferred_joining}</div>
            </div>
            <div className="rounded-lg bg-white p-3 border border-slate-200">
              <div className="font-semibold text-slate-700 mb-1">Placement &amp; Verification</div>
              <div>Confirmed Placed: {detail.company?.placed_students}</div>
              <div>Verified: {detail.company?.verified_placements} | Pending: {detail.company?.pending_verification} | Revoked: {detail.company?.revoked_placements}</div>
            </div>
            <div className="rounded-lg bg-white p-3 border border-slate-200">
              <div className="font-semibold text-slate-700 mb-1">Package Outcome</div>
              <div>Average: {formatPackageOrNA(detail.company?.average_package)}</div>
              <div>Highest: {formatPackageOrNA(detail.company?.highest_package)} | Lowest: {formatPackageOrNA(detail.company?.lowest_package)}</div>
            </div>
          </div>

          {Array.isArray(detail.stage_breakdown) && detail.stage_breakdown.length > 0 && (
            <div className="rounded-lg bg-white p-3 border border-slate-200 text-xs">
              <div className="font-semibold text-slate-700 mb-2">Recruitment Stages</div>
              <div className="flex flex-wrap gap-2">
                {detail.stage_breakdown.map((st) => (
                  <div
                    key={st.stage_key}
                    className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1"
                  >
                    <span className="font-medium">{st.stage_name}: </span>
                    <span className="font-bold">{st.candidates}</span>
                    <span className="text-slate-500">
                      {" "}
                      ({formatPlacementPercentage(st.conversion_from_previous_percentage)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(detail.department_breakdown) &&
            detail.department_breakdown.length > 0 && (
              <div className="rounded-lg bg-white p-3 border border-slate-200 text-xs">
                <div className="font-semibold text-slate-700 mb-2">
                  Company → Department Breakdown
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {detail.department_breakdown.map((d) => (
                    <div key={d.department_id} className="rounded bg-slate-50 p-2 border border-slate-100">
                      <div className="font-semibold">{d.department_name}</div>
                      <div>
                        Applicants: {d.applicants} | Selected: {d.selected_students} | Placed:{" "}
                        {d.placed_students} ({formatPlacementPercentage(d.placement_percentage)})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
