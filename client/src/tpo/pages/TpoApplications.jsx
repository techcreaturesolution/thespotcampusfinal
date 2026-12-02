import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiUsers,
  FiSearch,
  FiBriefcase,
  FiBookOpen,
  FiCheckCircle,
  FiXCircle,
  FiClock,
  FiCalendar,
  FiEye,
  FiX,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "../../common/components/Loading";
import PageHeader from "../../common/components/PageHeader";
import ApplicationStatusTimeline from "../../common/components/ApplicationStatusTimeline";

const STATUS_OPTIONS = [
  { value: "all", label: "All Statuses" },
  { value: "APPLIED", label: "Applied" },
  { value: "UNDER_REVIEW", label: "Under Review" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "INTERVIEW", label: "Interview" },
  { value: "SELECTED", label: "Selected" },
  { value: "REJECTED", label: "Rejected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
  { value: "ON_HOLD", label: "On Hold" },
];

const BULK_STATUS_OPTIONS = [
  { value: "UNDER_REVIEW", label: "Under Review" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "INTERVIEW", label: "Interview" },
  { value: "SELECTED", label: "Selected" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ON_HOLD", label: "On Hold" },
];

const SHORTLISTABLE_STATUSES = new Set(["APPLIED", "UNDER_REVIEW"]);
const TERMINAL_STATUSES = new Set(["SELECTED", "REJECTED", "WITHDRAWN"]);

const STATUS_BADGES = {
  APPLIED: "bg-amber-50 text-amber-700 border-amber-200",
  UNDER_REVIEW: "bg-blue-50 text-blue-700 border-blue-200",
  SHORTLISTED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  INTERVIEW: "bg-purple-50 text-purple-700 border-purple-200",
  SELECTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  ON_HOLD: "bg-orange-50 text-orange-700 border-orange-200",
  WITHDRAWN: "bg-slate-100 text-slate-500 border-slate-200",
};

const TpoApplications = () => {
  const [applications, setApplications] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    active: 0,
    shortlisted: 0,
    interview: 0,
    selected: 0,
    withdrawn: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, hasNext: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [opportunityType, setOpportunityType] = useState("all");
  const [eligibilityFilter, setEligibilityFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState([]);
  const [shortlistingId, setShortlistingId] = useState(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkTargetStatus, setBulkTargetStatus] = useState("SHORTLISTED");
  const [bulkReason, setBulkReason] = useState("");
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkSummary, setBulkSummary] = useState(null);

  const [detailApp, setDetailApp] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const fetchApplications = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
        sort: sortBy,
      });
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (opportunityType !== "all") params.set("opportunityType", opportunityType);
      if (eligibilityFilter !== "all") params.set("eligibilityStatus", eligibilityFilter);

      const { data } = await customFetch.get(`/application/institution?${params.toString()}`);
      setApplications(data.applications || []);
      if (data.summary) setSummary(data.summary);
      if (data.pagination) setPagination(data.pagination);
    } catch (err) {
      const msg = err?.response?.data?.error || "Failed to load student applications";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, searchQuery, statusFilter, opportunityType, eligibilityFilter]);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  const handleOpenDetail = async (appId) => {
    setDetailLoading(true);
    setDetailApp({ _id: appId });
    try {
      const { data } = await customFetch.get(`/application/institution/${appId}`);
      setDetailApp(data.application || null);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to load application details");
      setDetailApp(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleShortlistOne = async (appId) => {
    if (shortlistingId) return;
    setShortlistingId(appId);
    try {
      const { data } = await customFetch.post(`/application/${appId}/shortlist`, {});
      toast.success(data?.msg || "Application shortlisted successfully.");
      await fetchApplications();
      setSelectedIds((prev) => prev.filter((id) => id !== appId));
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to shortlist application");
    } finally {
      setShortlistingId(null);
    }
  };

  const handleBulkStatusUpdate = async (e) => {
    e.preventDefault();
    if (bulkSubmitting || selectedIds.length === 0) return;
    setBulkSubmitting(true);
    setBulkSummary(null);
    try {
      const { data } = await customFetch.patch("/application/bulk-status", {
        applicationIds: selectedIds,
        status: bulkTargetStatus,
        reason: bulkReason.trim() || null,
      });
      setBulkSummary(data);
      const msg = `Updated: ${data?.updatedCount || 0}, Already in target status: ${data?.alreadyInTargetStatusCount || 0}, Failed: ${data?.failedCount || 0}`;
      if ((data?.failedCount || 0) > 0) toast.warning(msg);
      else toast.success(msg);
      setBulkModalOpen(false);
      setBulkReason("");
      setSelectedIds([]);
      await fetchApplications();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Bulk status update failed");
    } finally {
      setBulkSubmitting(false);
    }
  };

  const visibleSelectableIds = applications
    .filter((a) => !TERMINAL_STATUSES.has(String(a.canonical_status || "APPLIED").toUpperCase()))
    .map((a) => a._id);
  const allVisibleSelected =
    visibleSelectableIds.length > 0 &&
    visibleSelectableIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleSelectableIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...visibleSelectableIds])]);
    }
  };

  const toggleRow = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== "all" ||
    opportunityType !== "all" ||
    eligibilityFilter !== "all";

  if (loading && applications.length === 0) return <Loading />;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FiUsers}
        title="TPO Application Management"
        subtitle="Review, filter, shortlist, and manage student applications in your institutional scope."
        badge={`${pagination.total} applications`}
      />

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Total", val: summary.total, icon: FiUsers, cls: "bg-indigo-50 text-[#3730a3]" },
          { label: "Active", val: summary.active, icon: FiClock, cls: "bg-amber-50 text-amber-600" },
          { label: "Shortlisted", val: summary.shortlisted, icon: FiCheckCircle, cls: "bg-blue-50 text-blue-600" },
          { label: "Interview", val: summary.interview, icon: FiBriefcase, cls: "bg-purple-50 text-purple-600" },
          { label: "Selected", val: summary.selected, icon: FiCheckCircle, cls: "bg-emerald-50 text-emerald-600" },
          { label: "Withdrawn", val: summary.withdrawn, icon: FiXCircle, cls: "bg-slate-100 text-slate-600" },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${card.cls}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">{card.label}</p>
                <h4 className="text-lg font-extrabold text-slate-800">{card.val ?? 0}</h4>
              </div>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-xl px-4 py-3 text-xs font-semibold">
          {error}
        </div>
      )}

      {bulkSummary && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs text-slate-700 flex items-center justify-between gap-4">
          <span>
            Last Bulk Update ({bulkSummary.targetStatus}):{" "}
            <strong>Updated {bulkSummary.updatedCount}</strong> •{" "}
            <strong>Already in target {bulkSummary.alreadyInTargetStatusCount}</strong> •{" "}
            <strong>Failed {bulkSummary.failedCount}</strong>
          </span>
          <button type="button" onClick={() => setBulkSummary(null)} className="text-slate-400 hover:text-slate-700 font-bold">
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
            <input
              type="text"
              aria-label="Search applications"
              placeholder="Search student, company, job, drive..."
              className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#3730a3]"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <select
            aria-label="Filter by opportunity type"
            value={opportunityType}
            onChange={(e) => {
              setOpportunityType(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50"
          >
            <option value="all">All Types</option>
            <option value="Job">Job</option>
            <option value="Internship">Internship</option>
            <option value="Placement Drive">Placement Drive</option>
          </select>

          <select
            aria-label="Filter by eligibility"
            value={eligibilityFilter}
            onChange={(e) => {
              setEligibilityFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50"
          >
            <option value="all">All Eligibility</option>
            <option value="ELIGIBLE">Eligible</option>
            <option value="OVERRIDDEN">Overridden</option>
          </select>

          <select
            aria-label="Sort applications"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="updated">Recently Updated</option>
            <option value="student_name">Student Name</option>
            <option value="company">Company</option>
            <option value="status">Status</option>
          </select>

          {selectedIds.length > 0 && (
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setBulkModalOpen(true)}
                className="px-3 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-[#2e288a]"
              >
                Bulk Update Status ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                Deselect All
              </button>
            </div>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[#f8f9fd] text-[#3730a3] border-b border-slate-200/80">
                <th className="py-3.5 px-4 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all visible applications"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="accent-[#3730a3]"
                  />
                </th>
                <th className="text-left py-3.5 px-4 font-extrabold uppercase tracking-wider text-xs">Student</th>
                <th className="text-left py-3.5 px-4 font-extrabold uppercase tracking-wider text-xs">Opportunity & Company</th>
                <th className="text-left py-3.5 px-4 font-extrabold uppercase tracking-wider text-xs">Resume & Eligibility</th>
                <th className="text-left py-3.5 px-4 font-extrabold uppercase tracking-wider text-xs">Status & Stage</th>
                <th className="text-right py-3.5 px-4 font-extrabold uppercase tracking-wider text-xs">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {applications.map((app) => {
                const student = app.student_id || {};
                const job = app.job_id || {};
                const company = job.job_company_id || {};
                const status = String(app.canonical_status || "APPLIED").toUpperCase();
                const isShortlistable = SHORTLISTABLE_STATUSES.has(status);
                const isSelectable = !TERMINAL_STATUSES.has(status);

                return (
                  <tr key={app._id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-4 px-4 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Select ${student.student_name || "application"}`}
                        disabled={!isSelectable}
                        checked={selectedIds.includes(app._id)}
                        onChange={() => toggleRow(app._id)}
                        className="accent-[#3730a3] disabled:opacity-40"
                      />
                    </td>
                    <td className="py-4 px-4">
                      <p className="font-extrabold text-slate-800">{student.student_name || "Unknown"}</p>
                      <p className="text-[11px] text-slate-500">
                        {student.degree_id?.degree_name || "-"} • {student.branch_id?.branch_name || "-"}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        <FiCalendar className="inline w-3 h-3 mr-1" />
                        {app.createdAt ? new Date(app.createdAt).toLocaleDateString() : "-"}
                      </p>
                    </td>
                    <td className="py-4 px-4">
                      <p className="font-extrabold text-slate-800">{job.job_title || "-"}</p>
                      <p className="text-[11px] text-slate-500 flex items-center gap-1">
                        <FiBriefcase className="w-3 h-3" /> {company.company_name || "-"} • {app.opportunity_type}
                      </p>
                      {app.placement_drive_id?.name && (
                        <p className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                          Drive: {app.placement_drive_id.name}
                        </p>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      <p className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <FiBookOpen className="w-3.5 h-3.5 text-slate-400" />
                        {app.submitted_resume_snapshot?.title || "Profile CV"}
                      </p>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200">
                        {app.eligibility_status || "ELIGIBLE"}
                      </span>
                    </td>
                    <td className="py-4 px-4">
                      <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-block ${STATUS_BADGES[status] || STATUS_BADGES.APPLIED}`}>
                        {status}
                      </span>
                      {app.current_stage && (
                        <p className="text-[10px] text-slate-500 mt-1 font-semibold">
                          Stage: {app.current_stage}
                        </p>
                      )}
                    </td>
                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {isShortlistable && (
                          <button
                            type="button"
                            disabled={shortlistingId === app._id}
                            onClick={() => handleShortlistOne(app._id)}
                            className="px-2.5 py-1 rounded-lg bg-[#3730a3] hover:bg-[#2e288a] disabled:opacity-50 text-white text-[11px] font-bold"
                          >
                            {shortlistingId === app._id ? "Shortlisting..." : "Shortlist"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenDetail(app._id)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <FiEye className="w-3.5 h-3.5" /> Details
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {applications.length === 0 && (
                <tr>
                  <td colSpan="6" className="text-center py-16 text-slate-400">
                    <FiUsers className="w-10 h-10 mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">
                      {hasActiveFilters
                        ? "No applications match current filters."
                        : "No applications found in your authorized scope."}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
          <span>
            Page {pagination.page} • Total {pagination.total}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!pagination.hasNext}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 font-bold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Status Modal */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50">
              <h3 className="text-sm font-extrabold text-slate-900">
                Update status for {selectedIds.length} selected applications?
              </h3>
            </div>
            <form onSubmit={handleBulkStatusUpdate} className="p-6 space-y-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Target Status</label>
                <select
                  value={bulkTargetStatus}
                  onChange={(e) => setBulkTargetStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
                >
                  {BULK_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">Reason (optional)</label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={bulkSubmitting}
                  onClick={() => setBulkModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkSubmitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold disabled:opacity-50"
                >
                  {bulkSubmitting ? "Updating..." : "Confirm Update"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white shadow-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Application Details</h3>
              <button type="button" onClick={() => setDetailApp(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <FiX className="w-5 h-5" />
              </button>
            </div>
            {detailLoading ? (
              <p className="text-xs text-slate-500">Loading application details...</p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <p className="font-bold text-slate-500 uppercase text-[10px]">Student</p>
                    <p className="font-extrabold text-slate-800 mt-0.5">{detailApp.student_id?.student_name || "-"}</p>
                    <p className="text-slate-500">{detailApp.student_id?.student_email || ""}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <p className="font-bold text-slate-500 uppercase text-[10px]">Opportunity & Company</p>
                    <p className="font-extrabold text-slate-800 mt-0.5">{detailApp.job_id?.job_title || "-"}</p>
                    <p className="text-slate-500">{detailApp.job_id?.job_company_id?.company_name || "-"}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <p className="font-bold text-slate-500 uppercase text-[10px]">Selected Resume</p>
                    <p className="font-bold text-indigo-700 mt-0.5">{detailApp.submitted_resume_snapshot?.title || "Profile CV"}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <p className="font-bold text-slate-500 uppercase text-[10px]">Eligibility & Stage</p>
                    <p className="font-bold text-slate-800 mt-0.5">{detailApp.eligibility_status || "ELIGIBLE"}</p>
                    {detailApp.current_stage && <p className="text-slate-500">Stage: {detailApp.current_stage}</p>}
                  </div>
                </div>
                {detailApp.canonical_status === "WITHDRAWN" && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Withdrawn {detailApp.withdrawn_at ? `on ${new Date(detailApp.withdrawn_at).toLocaleString()}` : ""}
                    {detailApp.withdrawal_reason ? ` — Reason: ${detailApp.withdrawal_reason}` : ""}
                  </div>
                )}
                <ApplicationStatusTimeline applicationId={detailApp._id} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TpoApplications;
