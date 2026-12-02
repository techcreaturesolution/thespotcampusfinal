import React, { useCallback, useEffect, useState } from "react";
import { useOutletContext, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import Loading from "../../common/components/Loading";
import RejectionReasonsList from "../../common/components/RejectionReasonsList";
import EligibilityOverrideModal from "../../common/components/EligibilityOverrideModal";
import EligibilityHistoryTimeline from "../../common/components/EligibilityHistoryTimeline";
import {
  canManageEligibilityOverrides,
  getEligibilityBadgeMeta,
} from "../../utils/eligibilityOperations";

export default function JobEligibilityOperationsPage() {
  const { id: jobId } = useParams();
  const outlet = useOutletContext() || {};
  const userRole = outlet.role || "";

  const [activeTab, setActiveTab] = useState("results");
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [evaluatingSingle, setEvaluatingSingle] = useState(false);
  const [evaluatingBulk, setEvaluatingBulk] = useState(false);
  const [singleStudentId, setSingleStudentId] = useState("");
  const [bulkSummary, setBulkSummary] = useState(null);
  const [selectedStudentResult, setSelectedStudentResult] = useState(null);
  const [overrideTarget, setOverrideTarget] = useState(null);
  const [error, setError] = useState("");

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), limit: "15" });
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await customFetch.get(`/jobs/${jobId}/eligibility/results?${params.toString()}`);
      setResults(res.data?.results || []);
      setTotalPages(res.data?.pagination?.totalPages || res.data?.pagination?.total_pages || 1);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load eligibility results");
    } finally {
      setLoading(false);
    }
  }, [jobId, page, statusFilter, search]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const handleEvaluateSingle = async (e) => {
    e.preventDefault();
    const targetId = singleStudentId.trim();
    if (!targetId || evaluatingSingle) return;

    setEvaluatingSingle(true);
    try {
      const res = await customFetch.post(`/jobs/${jobId}/eligibility/evaluate`, {
        studentId: targetId,
      });
      toast.success("Student eligibility evaluated");
      setSelectedStudentResult(res.data?.evaluation || null);
      setSingleStudentId("");
      await loadResults();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Single evaluation failed");
    } finally {
      setEvaluatingSingle(false);
    }
  };

  const handleEvaluateBulk = async () => {
    if (evaluatingBulk) return;
    setEvaluatingBulk(true);
    setBulkSummary(null);
    try {
      const res = await customFetch.post(`/jobs/${jobId}/eligibility/evaluate-bulk`, {});
      setBulkSummary(res.data?.summary || res.data);
      toast.success("Bulk eligibility evaluation completed");
      await loadResults();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Bulk evaluation failed");
    } finally {
      setEvaluatingBulk(false);
    }
  };

  const handleViewStudentDetail = async (studentId) => {
    try {
      const res = await customFetch.get(`/jobs/${jobId}/eligibility/results/${studentId}`);
      setSelectedStudentResult(res.data?.result || null);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to load student eligibility detail");
    }
  };

  const canOverride = canManageEligibilityOverrides(userRole);

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Job Eligibility Operations</h1>
          <p className="text-sm text-slate-500">Opportunity ID: {jobId}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("results")}
            className={`rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === "results"
                ? "bg-indigo-600 text-white"
                : "border border-slate-300 bg-white text-slate-700"
            }`}
          >
            Evaluate & Results
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === "history"
                ? "bg-indigo-600 text-white"
                : "border border-slate-300 bg-white text-slate-700"
            }`}
          >
            Eligibility History
          </button>
        </div>
      </div>

      {activeTab === "results" && (
        <>
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs md:grid-cols-2">
            <form onSubmit={handleEvaluateSingle} className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Evaluate Single Student (Student ID)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter student ObjectId"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={singleStudentId}
                  onChange={(e) => setSingleStudentId(e.target.value)}
                />
              </div>
              <button
                type="submit"
                disabled={evaluatingSingle}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {evaluatingSingle ? "Evaluating..." : "Evaluate"}
              </button>
            </form>

            <div className="flex items-end justify-between gap-3 md:justify-end">
              <button
                type="button"
                disabled={evaluatingBulk}
                onClick={handleEvaluateBulk}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {evaluatingBulk ? "Evaluating All..." : "Bulk Evaluate / Refresh All"}
              </button>
            </div>
          </div>

          {bulkSummary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
              Evaluated: {bulkSummary.totalEvaluated ?? bulkSummary.total ?? 0} • Eligible:{" "}
              {bulkSummary.eligibleCount ?? 0} • Ineligible: {bulkSummary.ineligibleCount ?? 0}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="search"
              placeholder="Search by student name or ID..."
              className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
            />

            <select
              aria-label="Filter eligibility status"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
            >
              <option value="ALL">All Results</option>
              <option value="ELIGIBLE">Eligible</option>
              <option value="INELIGIBLE">Ineligible</option>
              <option value="INCOMPLETE_PROFILE">Incomplete Profile</option>
              <option value="OVERRIDDEN">Overridden</option>
            </select>
          </div>

          {error && (
            <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              <span>{error}</span>
              <button
                type="button"
                onClick={loadResults}
                className="rounded border border-rose-300 bg-white px-3 py-1 font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <Loading />
          ) : results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              No eligibility results found. Run evaluation to generate results.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Effective Status</th>
                    <th className="px-4 py-3">Rule Version</th>
                    <th className="px-4 py-3">Evaluated At</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {results.map((row) => {
                    const status = row.effective_status || row.status || row.result || "UNCHECKED";
                    const badge = getEligibilityBadgeMeta(status);
                    const studentId = row.student_id?._id || row.student_id;
                    const studentName =
                      row.student_id?.name || row.student_name || String(studentId || "");

                    return (
                      <tr key={row._id || studentId} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <div>{studentName}</div>
                          {row.is_stale && (
                            <span className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              Stale (Rules Updated)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 font-semibold ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                          {row.overridden && (
                            <span className="ml-1.5 text-[10px] font-semibold text-indigo-700">
                              (Overridden)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          v{row.rule_version || row.ruleSetVersion || 1}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {row.evaluated_at
                            ? new Date(row.evaluated_at).toLocaleString()
                            : "—"}
                        </td>
                        <td className="px-4 py-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleViewStudentDetail(studentId)}
                            className="rounded border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Details
                          </button>
                          {canOverride && (
                            <button
                              type="button"
                              onClick={() =>
                                setOverrideTarget({ studentId, studentName })
                              }
                              className="rounded border border-indigo-300 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-50"
                            >
                              Override
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-xs text-slate-600">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}

          {selectedStudentResult && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Student Eligibility Detail ({String(selectedStudentResult.student_id || "")})
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedStudentResult(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                >
                  Dismiss
                </button>
              </div>
              <RejectionReasonsList result={selectedStudentResult} />
            </div>
          )}
        </>
      )}

      {activeTab === "history" && <EligibilityHistoryTimeline jobId={jobId} />}

      <EligibilityOverrideModal
        isOpen={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        jobId={jobId}
        studentId={overrideTarget?.studentId}
        studentName={overrideTarget?.studentName}
        userRole={userRole}
        onUpdated={loadResults}
      />
    </div>
  );
}
