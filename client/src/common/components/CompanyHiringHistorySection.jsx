import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FiAward,
  FiBell,
  FiBriefcase,
  FiCheckCircle,
  FiClock,
  FiEdit3,
  FiEye,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiUser,
  FiUsers,
  FiX,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "./Loading";
import {
  HIRING_HISTORY_OUTCOME_OPTIONS,
  OUTCOME_BADGE_MAP,
  groupHiringHistoryByYear,
  validateCorrectionForm,
  validateHiringHistoryForm,
} from "../../utils/companyHiringHistoryValidation";
import { zonedDateTimeToUtcIso } from "../../utils/companyReminderValidation";

const CompanyHiringHistorySection = ({
  companyId = "",
  companyName = "",
  canManage = true,
  canCorrect = false,
}) => {
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [pagination, setPagination] = useState({ total: 0, hasNextPage: false, nextCursor: null });

  const [yearFilter, setYearFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState("");
  const [search, setSearch] = useState("");

  const [recruiters, setRecruiters] = useState([]);
  const [contacts, setContacts] = useState([]);

  const [detailTarget, setDetailTarget] = useState(null);
  const [correctTarget, setCorrectTarget] = useState(null);
  const [reminderHistoryTarget, setReminderHistoryTarget] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [createForm, setCreateForm] = useState({
    role_title: "",
    hiring_cycle: `${new Date().getUTCFullYear()} Campus Drive`,
    hiring_date: new Date().toISOString().slice(0, 10),
    outcome: "COMPLETED",
    openings_count: 1,
    applications_count: 0,
    shortlisted_count: 0,
    interviewed_count: 0,
    selected_count: 0,
    offered_count: 0,
    joined_count: 0,
    historical_recruiter_id: "",
    historical_contact_id: "",
    notes: "",
  });
  const [formErrors, setFormErrors] = useState({});

  const [correctForm, setCorrectForm] = useState({
    outcome: "COMPLETED",
    openings_count: 0,
    applications_count: 0,
    shortlisted_count: 0,
    interviewed_count: 0,
    selected_count: 0,
    offered_count: 0,
    joined_count: 0,
    reason: "",
    notes: "",
  });

  const [reminderForm, setReminderForm] = useState({
    title: "",
    dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    dueTime: "10:00",
    reason: "",
  });

  const buildQueryString = useCallback(
    (cursorVal = null) => {
      const params = new URLSearchParams({ limit: "20" });
      if (yearFilter) params.set("year", yearFilter);
      if (outcomeFilter) params.set("outcome", outcomeFilter);
      if (search.trim()) params.set("search", search.trim());
      if (cursorVal) params.set("cursor", cursorVal);
      return params.toString();
    },
    [outcomeFilter, search, yearFilter],
  );

  const fetchHistory = useCallback(
    async ({ append = false, cursor = null } = {}) => {
      if (!companyId) {
        setItems([]);
        setSummary(null);
        setLoading(false);
        return;
      }
      if (append) setLoadingMore(true);
      else setLoading(true);
      setErrorMsg("");

      try {
        const requests = [
          customFetch.get(`/companies/${companyId}/hiring-history?${buildQueryString(cursor)}`),
        ];
        if (!append) {
          requests.push(customFetch.get(`/companies/${companyId}/hiring-history/summary`));
        }

        const [listRes, summaryRes] = await Promise.all(requests);
        const fetched = Array.isArray(listRes.data?.items) ? listRes.data.items : [];
        setItems((prev) => (append ? [...prev, ...fetched] : fetched));
        if (listRes.data?.pagination) setPagination(listRes.data.pagination);
        if (summaryRes?.data) setSummary(summaryRes.data);
      } catch (err) {
        setErrorMsg(err?.response?.data?.msg || "Failed to load company hiring history.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [buildQueryString, companyId],
  );

  const fetchPeopleOptions = useCallback(async () => {
    if (!companyId || !canManage) return;
    try {
      const [recRes, conRes] = await Promise.allSettled([
        customFetch.get(`/companies/${companyId}/recruiters?limit=50`),
        customFetch.get(`/companies/${companyId}/contacts?limit=50`),
      ]);
      if (recRes.status === "fulfilled") {
        setRecruiters(Array.isArray(recRes.value?.data?.items) ? recRes.value.data.items : []);
      }
      if (conRes.status === "fulfilled") {
        setContacts(Array.isArray(conRes.value?.data?.items) ? conRes.value.data.items : []);
      }
    } catch {
      // Optional dropdown enrichment
    }
  }, [canManage, companyId]);

  useEffect(() => {
    fetchHistory({ append: false, cursor: null });
  }, [fetchHistory]);

  useEffect(() => {
    fetchPeopleOptions();
  }, [fetchPeopleOptions]);

  const yearGroups = useMemo(() => groupHiringHistoryByYear(items), [items]);

  const yearChoices = useMemo(() => {
    const curYear = new Date().getUTCFullYear();
    const list = [];
    for (let y = curYear; y >= curYear - 6; y -= 1) list.push(y);
    return list;
  }, []);

  const handleFinalizeOpenJob = async (job) => {
    setSubmitting(true);
    try {
      await customFetch.post(`/companies/${companyId}/hiring-history/finalize-job/${job.id}`, {
        close_job: true,
        outcome: "COMPLETED",
      });
      toast.success(`Finalized hiring history for ${job.job_title}.`);
      fetchHistory({ append: false, cursor: null });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not finalize hiring cycle for job.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const check = validateHiringHistoryForm(createForm);
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...createForm,
        openings_count: Number(createForm.openings_count),
        applications_count: Number(createForm.applications_count),
        shortlisted_count: Number(createForm.shortlisted_count),
        interviewed_count: Number(createForm.interviewed_count),
        selected_count: Number(createForm.selected_count),
        offered_count: Number(createForm.offered_count),
        joined_count: Number(createForm.joined_count),
      };
      if (!payload.historical_recruiter_id) delete payload.historical_recruiter_id;
      if (!payload.historical_contact_id) delete payload.historical_contact_id;
      await customFetch.post(`/companies/${companyId}/hiring-history`, payload);
      toast.success("Historical hiring record finalized.");
      setShowCreateModal(false);
      fetchHistory({ append: false, cursor: null });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to record hiring history.");
    } finally {
      setSubmitting(false);
    }
  };

  const openCorrectModal = (record) => {
    setCorrectForm({
      outcome: record.outcome || "COMPLETED",
      openings_count: record.metrics?.openings_count ?? 0,
      applications_count: record.metrics?.applications_count ?? 0,
      shortlisted_count: record.metrics?.shortlisted_count ?? 0,
      interviewed_count: record.metrics?.interviewed_count ?? 0,
      selected_count: record.metrics?.selected_count ?? 0,
      offered_count: record.metrics?.offered_count ?? 0,
      joined_count: record.metrics?.joined_count ?? 0,
      reason: "",
      notes: record.notes || "",
    });
    setFormErrors({});
    setCorrectTarget(record);
  };

  const handleCorrectSubmit = async (e) => {
    e.preventDefault();
    if (!correctTarget) return;
    const check = validateCorrectionForm(correctForm);
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }

    setSubmitting(true);
    try {
      await customFetch.patch(`/hiring-history/${correctTarget.id}/correct`, {
        ...correctForm,
        openings_count: Number(correctForm.openings_count),
        applications_count: Number(correctForm.applications_count),
        shortlisted_count: Number(correctForm.shortlisted_count),
        interviewed_count: Number(correctForm.interviewed_count),
        selected_count: Number(correctForm.selected_count),
        offered_count: Number(correctForm.offered_count),
        joined_count: Number(correctForm.joined_count),
      });
      toast.success("Hiring history amended with audit trail.");
      setCorrectTarget(null);
      fetchHistory({ append: false, cursor: null });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to apply historical correction.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateFollowUpReminder = async (e) => {
    e.preventDefault();
    if (!reminderHistoryTarget) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const dueAtIso = zonedDateTimeToUtcIso(reminderForm.dueDate, reminderForm.dueTime, tz);
    if (!dueAtIso || new Date(dueAtIso).getTime() <= Date.now()) {
      toast.error("Reminder due date & time must be in the future.");
      return;
    }

    setSubmitting(true);
    try {
      await customFetch.post(`/companies/${companyId}/reminders`, {
        title: reminderForm.title.trim(),
        description: `Follow-up linked to historical hiring cycle: ${reminderHistoryTarget.role_snapshot?.role_title} (${reminderHistoryTarget.hiring_year})`,
        target_entity_type: "HIRING_HISTORY",
        target_entity_id: reminderHistoryTarget.id,
        due_at: dueAtIso,
        timezone: tz,
      });
      toast.success("Follow-up reminder linked to hiring record.");
      setReminderHistoryTarget(null);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not schedule linked reminder.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Authoritative Separation: Historical Snapshot vs Live Current Open Hiring */}
      {summary && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Historical Cycles
              </p>
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                {summary.historical_summary?.total_cycles ?? 0}
              </p>
              <span className="text-[10px] font-semibold text-teal-700">HISTORICAL SNAPSHOT</span>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Total Selected
              </p>
              <p className="text-xl font-extrabold text-[#3730a3] mt-1">
                {summary.historical_summary?.total_selected ?? 0}
              </p>
              <span className="text-[10px] font-semibold text-slate-500">
                {summary.historical_summary?.total_offered ?? 0} Offered
              </span>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Total Joined
              </p>
              <p className="text-xl font-extrabold text-emerald-700 mt-1">
                {summary.historical_summary?.total_joined ?? 0}
              </p>
              <span className="text-[10px] font-semibold text-slate-500">
                of {summary.historical_summary?.total_openings ?? 0} openings
              </span>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Join Conversion
              </p>
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                {summary.historical_summary?.hiring_success_rate ?? 0}%
              </p>
              <span className="text-[10px] font-semibold text-slate-500">
                Joined / Offered
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#3730a3]">
                Current Open Hiring (Live)
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-[#3730a3]">
                {summary.current_open_hiring?.open_jobs_count ?? 0} Active Jobs
              </span>
            </div>
            {summary.current_open_hiring?.active_jobs?.length > 0 ? (
              <div className="mt-2 space-y-1.5 max-h-24 overflow-y-auto">
                {summary.current_open_hiring.active_jobs.slice(0, 3).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between gap-2 bg-white rounded-xl px-2.5 py-1.5 border border-indigo-100 text-xs"
                  >
                    <span className="font-semibold text-slate-800 truncate">{job.job_title}</span>
                    {canManage && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleFinalizeOpenJob(job)}
                        className="shrink-0 px-2 py-0.5 rounded-lg bg-[#3730a3] text-white text-[11px] font-bold hover:bg-[#312e81]"
                      >
                        Finalize Cycle
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 mt-2">
                No active open job postings currently in progress.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Server-side Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by hiring year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="">All Years</option>
            {yearChoices.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by outcome"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            {HIRING_HISTORY_OUTCOME_OPTIONS.map((opt) => (
              <option key={opt.value || "ALL"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="relative">
            <FiSearch className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search role, cycle, recruiter..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#3730a3]/20"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchHistory({ append: false, cursor: null })}
            title="Refresh"
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <FiRefreshCw className="w-4 h-4" />
          </button>
          {canManage && companyId && (
            <button
              type="button"
              onClick={() => {
                setFormErrors({});
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-[#312e81]"
            >
              <FiPlus className="w-4 h-4" />
              Record Hiring Cycle
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="py-10 flex justify-center">
          <Loading />
        </div>
      ) : errorMsg ? (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {errorMsg}
        </div>
      ) : yearGroups.length === 0 ? (
        <div className="py-12 text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
          <FiAward className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No historical hiring records found</p>
          <p className="text-xs text-slate-500 mt-1">
            Completed job cycles and finalized campus drives will appear chronologically here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {yearGroups.map((group) => (
            <div key={group.year} className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <h3 className="text-sm font-extrabold text-slate-900">{group.year}</h3>
                <span className="text-xs font-semibold text-slate-500">
                  {group.items.length} {group.items.length === 1 ? "cycle" : "cycles"} •{" "}
                  {group.totalJoined} joined ({group.totalSelected} selected)
                </span>
              </div>

              <div className="space-y-2.5">
                {group.items.map((item) => {
                  const badgeCls =
                    OUTCOME_BADGE_MAP[item.outcome] || "bg-slate-100 text-slate-700 border-slate-200";
                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-slate-200/90 bg-white p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-indigo-200 transition"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badgeCls}`}
                          >
                            <FiCheckCircle className="w-3 h-3" />
                            {item.outcome}
                          </span>
                          {item.hiring_cycle && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                              {item.hiring_cycle}
                            </span>
                          )}
                          {item.revision > 1 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              <FiShield className="w-3 h-3" />
                              Rev {item.revision}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-extrabold text-slate-900">
                            {item.role_snapshot?.role_title}
                          </h4>
                          {item.role_snapshot?.job_type && (
                            <span className="text-xs text-slate-500">
                              • {item.role_snapshot.job_type}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                            <FiUsers className="w-3.5 h-3.5 text-[#3730a3]" />
                            {item.metrics?.joined_count ?? 0} joined / {item.metrics?.selected_count ?? 0} selected
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FiBriefcase className="w-3.5 h-3.5 text-slate-400" />
                            {item.metrics?.openings_count ?? 0} openings • {item.metrics?.applications_count ?? 0} applicants
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <FiClock className="w-3.5 h-3.5 text-slate-400" />
                            {item.hiring_date ? new Date(item.hiring_date).toLocaleDateString() : "—"}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                          {item.historical_recruiter?.name && (
                            <span className="inline-flex items-center gap-1">
                              <FiUser className="w-3 h-3 text-emerald-600" />
                              Historical Recruiter:{" "}
                              <strong className="text-slate-700">
                                {item.historical_recruiter.name}
                              </strong>
                            </span>
                          )}
                          {item.historical_contact?.name && (
                            <span>
                              Contact:{" "}
                              <strong className="text-slate-700">
                                {item.historical_contact.name}
                              </strong>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDetailTarget(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold hover:bg-slate-100"
                        >
                          <FiEye className="w-3.5 h-3.5" />
                          Details
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setReminderHistoryTarget(item);
                              setReminderForm({
                                title: `Post-hiring review: ${item.role_snapshot?.role_title}`,
                                dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
                                dueTime: "10:00",
                                reason: "",
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 text-[#3730a3] border border-indigo-200 text-xs font-bold hover:bg-indigo-100"
                          >
                            <FiBell className="w-3.5 h-3.5" />
                            Follow-up
                          </button>
                        )}
                        {canCorrect && (
                          <button
                            type="button"
                            onClick={() => openCorrectModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold hover:bg-amber-100"
                          >
                            <FiEdit3 className="w-3.5 h-3.5" />
                            Correct
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cursor Pagination */}
      {pagination.hasNextPage && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => fetchHistory({ append: true, cursor: pagination.nextCursor })}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-[#3730a3] hover:bg-slate-50"
          >
            {loadingMore ? "Loading..." : "Load Older Hiring Records"}
          </button>
        </div>
      )}

      {/* Detail Modal */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {detailTarget.role_snapshot?.role_title} ({detailTarget.hiring_year})
                </h3>
                <p className="text-xs text-slate-500">
                  Snapshot at {detailTarget.company_snapshot?.company_name} • Source:{" "}
                  {detailTarget.metrics?.metrics_source}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-slate-500 font-semibold">Applications</p>
                <p className="text-base font-extrabold text-slate-900">
                  {detailTarget.metrics?.applications_count ?? 0}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-slate-500 font-semibold">Shortlisted</p>
                <p className="text-base font-extrabold text-slate-900">
                  {detailTarget.metrics?.shortlisted_count ?? 0}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-slate-500 font-semibold">Interviewed</p>
                <p className="text-base font-extrabold text-slate-900">
                  {detailTarget.metrics?.interviewed_count ?? 0}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
                <p className="text-[#3730a3] font-semibold">Selected</p>
                <p className="text-base font-extrabold text-[#3730a3]">
                  {detailTarget.metrics?.selected_count ?? 0}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-amber-800 font-semibold">Offered</p>
                <p className="text-base font-extrabold text-amber-900">
                  {detailTarget.metrics?.offered_count ?? 0}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-emerald-800 font-semibold">Joined</p>
                <p className="text-base font-extrabold text-emerald-900">
                  {detailTarget.metrics?.joined_count ?? 0}
                </p>
              </div>
            </div>

            <div className="text-xs space-y-1 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <p>
                <strong>Historical Recruiter:</strong>{" "}
                {detailTarget.historical_recruiter?.name || "—"} (
                {detailTarget.historical_recruiter?.role || "N/A"})
              </p>
              <p>
                <strong>Historical Contact:</strong>{" "}
                {detailTarget.historical_contact?.name || "—"}
              </p>
              {detailTarget.notes && (
                <p>
                  <strong>Notes:</strong> {detailTarget.notes}
                </p>
              )}
            </div>

            {detailTarget.correction_history?.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <p className="font-bold text-slate-800">Audit Correction Log</p>
                {detailTarget.correction_history.map((c) => (
                  <div
                    key={c.revision}
                    className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200"
                  >
                    <p className="font-bold text-amber-900">
                      Rev {c.revision} — {c.reason}
                    </p>
                    <p className="text-[11px] text-amber-800">
                      Outcome: {c.previous_values?.outcome} → {c.new_values?.outcome} • Joined:{" "}
                      {c.previous_values?.joined_count} → {c.new_values?.joined_count}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Record Hiring Cycle Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-extrabold text-slate-900">
                Record Historical Hiring Cycle {companyName ? `— ${companyName}` : ""}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Role / Position *</label>
                <input
                  type="text"
                  value={createForm.role_title}
                  onChange={(e) => setCreateForm((f) => ({ ...f, role_title: e.target.value }))}
                  placeholder="e.g., Software Development Engineer"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
                {formErrors.role_title && <p className="text-rose-600 mt-1">{formErrors.role_title}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hiring Cycle</label>
                  <input
                    type="text"
                    value={createForm.hiring_cycle}
                    onChange={(e) => setCreateForm((f) => ({ ...f, hiring_cycle: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Completion Date *</label>
                  <input
                    type="date"
                    value={createForm.hiring_date}
                    onChange={(e) => setCreateForm((f) => ({ ...f, hiring_date: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Outcome *</label>
                  <select
                    value={createForm.outcome}
                    onChange={(e) => setCreateForm((f) => ({ ...f, outcome: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {HIRING_HISTORY_OUTCOME_OPTIONS.filter((o) => o.value).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {formErrors.hiring_date && <p className="text-rose-600">{formErrors.hiring_date}</p>}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ["openings_count", "Openings"],
                  ["applications_count", "Applications"],
                  ["selected_count", "Selected"],
                  ["offered_count", "Offered"],
                  ["joined_count", "Joined"],
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="block font-bold text-slate-700 mb-1">{label}</label>
                    <input
                      type="number"
                      min="0"
                      value={createForm[key]}
                      onChange={(e) => setCreateForm((f) => ({ ...f, [key]: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200"
                    />
                  </div>
                ))}
              </div>
              {formErrors.metrics && <p className="text-rose-600">{formErrors.metrics}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Historical Recruiter
                  </label>
                  <select
                    value={createForm.historical_recruiter_id}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, historical_recruiter_id: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">Default / Active Primary</option>
                    {recruiters.map((r) => (
                      <option key={r._id || r.id} value={r._id || r.id}>
                        {r.full_name || r.user?.full_name || r.email || r.recruiter_role}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Historical Contact</label>
                  <select
                    value={createForm.historical_contact_id}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, historical_contact_id: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">Default / Primary Contact</option>
                    {contacts.map((c) => (
                      <option key={c._id || c.id} value={c._id || c.id}>
                        {[c.first_name, c.last_name].filter(Boolean).join(" ") || c.email}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-[#312e81]"
                >
                  {submitting ? "Finalizing..." : "Finalize History"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Controlled Admin Correction Modal */}
      {correctTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              Audited Correction — {correctTarget.role_snapshot?.role_title}
            </h3>
            <form onSubmit={handleCorrectSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Outcome</label>
                <select
                  value={correctForm.outcome}
                  onChange={(e) => setCorrectForm((f) => ({ ...f, outcome: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {HIRING_HISTORY_OUTCOME_OPTIONS.filter((o) => o.value).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[
                  ["selected_count", "Selected"],
                  ["offered_count", "Offered"],
                  ["joined_count", "Joined"],
                ].map(([key, label]) => (
                  <div key={key}>
                    <label className="block font-bold text-slate-700 mb-1">{label}</label>
                    <input
                      type="number"
                      min="0"
                      value={correctForm[key]}
                      onChange={(e) => setCorrectForm((f) => ({ ...f, [key]: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200"
                    />
                  </div>
                ))}
              </div>
              {formErrors.metrics && <p className="text-rose-600">{formErrors.metrics}</p>}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Mandatory Audit Reason *
                </label>
                <input
                  type="text"
                  value={correctForm.reason}
                  onChange={(e) => setCorrectForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="Why is this finalized record being corrected?"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  required
                />
                {formErrors.reason && <p className="text-rose-600 mt-1">{formErrors.reason}</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCorrectTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold hover:bg-amber-700"
                >
                  {submitting ? "Saving..." : "Save Audited Correction"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Linked Follow-up Reminder Modal (S2-06 Integration) */}
      {reminderHistoryTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              Schedule Follow-up — {reminderHistoryTarget.role_snapshot?.role_title}
            </h3>
            <form onSubmit={handleCreateFollowUpReminder} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Reminder Title *</label>
                <input
                  type="text"
                  value={reminderForm.title}
                  onChange={(e) => setReminderForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Date *</label>
                  <input
                    type="date"
                    value={reminderForm.dueDate}
                    onChange={(e) => setReminderForm((f) => ({ ...f, dueDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    required
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Time *</label>
                  <input
                    type="time"
                    value={reminderForm.dueTime}
                    onChange={(e) => setReminderForm((f) => ({ ...f, dueTime: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReminderHistoryTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-[#312e81]"
                >
                  {submitting ? "Scheduling..." : "Schedule Follow-up"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompanyHiringHistorySection;
