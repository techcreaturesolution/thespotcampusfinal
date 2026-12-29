import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiClock,
  FiBriefcase,
  FiUsers,
  FiShield,
  FiStar,
  FiMail,
  FiSearch,
  FiAlertCircle,
  FiRefreshCw,
  FiPlus,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "./Loading";
import {
  ACTIVITY_CATEGORIES,
  CATEGORY_BADGES,
  formatCompanyActivityMessage,
} from "../../utils/companyActivityFormatting";

const CATEGORY_ICONS = {
  COMPANY: FiBriefcase,
  CONTACT: FiUsers,
  RECRUITER: FiShield,
  PRIMARY_RECRUITER: FiStar,
  INVITATION: FiMail,
};

const CompanyActivityTimeline = ({
  companyId,
  companyName = "",
}) => {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ limit: 20, total: 0, hasNextPage: false, nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showLogForm, setShowLogForm] = useState(false);
  const [logSaving, setLogSaving] = useState(false);
  const [logForm, setLogForm] = useState({
    activity_type: "CALL",
    summary: "",
    outcome: "",
    next_followup: "",
  });

  const handleLogActivity = async (e) => {
    e.preventDefault();
    if (!companyId || !logForm.summary.trim()) return;
    setLogSaving(true);
    try {
      await customFetch.post(`/companies/${companyId}/activities`, {
        activity_type: logForm.activity_type,
        summary: logForm.summary.trim(),
        outcome: logForm.outcome.trim() || undefined,
        next_followup: logForm.next_followup ? new Date(logForm.next_followup).toISOString() : undefined,
      });
      toast.success("Activity logged");
      setLogForm({ activity_type: "CALL", summary: "", outcome: "", next_followup: "" });
      setShowLogForm(false);
      fetchTimeline({ cursor: null, append: false });
    } catch (err) {
      toast.error(err?.response?.data?.msg || err?.response?.data?.message || "Failed to log activity");
    } finally {
      setLogSaving(false);
    }
  };

  const fetchTimeline = useCallback(
    async ({ cursor = null, append = false } = {}) => {
      if (!companyId) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setErrorMsg("");

      try {
        const params = new URLSearchParams({ limit: "20" });
        if (category) params.set("event_category", category);
        if (search.trim()) params.set("search", search.trim());
        if (fromDate) params.set("from", new Date(`${fromDate}T00:00:00.000Z`).toISOString());
        if (toDate) params.set("to", new Date(`${toDate}T23:59:59.999Z`).toISOString());
        if (cursor) params.set("cursor", cursor);

        const { data } = await customFetch.get(`/companies/${companyId}/activities?${params.toString()}`);
        const newItems = Array.isArray(data?.items) ? data.items : [];
        setItems((prev) => (append ? [...prev, ...newItems] : newItems));
        setPagination(
          data?.pagination || { limit: 20, total: newItems.length, hasNextPage: false, nextCursor: null },
        );
      } catch (err) {
        if (!append) setItems([]);
        setErrorMsg(err?.response?.data?.msg || "Failed to load company activity timeline");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [companyId, category, search, fromDate, toDate],
  );

  useEffect(() => {
    fetchTimeline({ cursor: null, append: false });
  }, [fetchTimeline]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">
            Activity Timeline {companyName ? `— ${companyName}` : ""}
          </h3>
          <p className="text-xs text-slate-500">
            Chronological history of company profile updates, contacts, recruiters, invitations, and primary ownership.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowLogForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#3730a3] text-xs font-bold text-white hover:bg-indigo-800"
          >
            <FiPlus className="w-3.5 h-3.5" /> Log Activity
          </button>
          <button
            type="button"
            onClick={() => fetchTimeline({ cursor: null, append: false })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <FiRefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {showLogForm && (
        <form onSubmit={handleLogActivity} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-indigo-50/50 p-3 rounded-xl border border-indigo-200">
          <div className="sm:col-span-3">
            <select
              value={logForm.activity_type}
              onChange={(e) => setLogForm((p) => ({ ...p, activity_type: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
            >
              <option value="CALL">Phone Call</option>
              <option value="EMAIL">Email</option>
              <option value="MEETING">Meeting</option>
              <option value="FOLLOW_UP">Follow-up</option>
              <option value="NOTE">Note</option>
            </select>
          </div>
          <div className="sm:col-span-4">
            <input
              type="text"
              required
              placeholder="Activity summary..."
              value={logForm.summary}
              onChange={(e) => setLogForm((p) => ({ ...p, summary: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div className="sm:col-span-3">
            <input
              type="text"
              placeholder="Outcome (optional)"
              value={logForm.outcome}
              onChange={(e) => setLogForm((p) => ({ ...p, outcome: e.target.value }))}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={logSaving}
              className="w-full px-3 py-1.5 rounded-lg bg-[#3730a3] text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              {logSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-slate-50/70 p-3 rounded-xl border border-slate-200/80">
        <div className="sm:col-span-4 relative">
          <FiSearch className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search activity title or type..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
          >
            {ACTIVITY_CATEGORIES.map((c) => (
              <option key={c.value || "all"} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
          />
        </div>
        <div className="sm:col-span-2">
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white outline-none focus:border-[#3730a3]"
          />
        </div>
        <div className="sm:col-span-1 flex items-center justify-end text-[11px] font-bold text-slate-500">
          {pagination.total} logs
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : errorMsg ? (
        <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-2">
          <FiAlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
          <p className="text-xs font-bold text-rose-700">{errorMsg}</p>
          <button
            type="button"
            onClick={() => fetchTimeline({ cursor: null, append: false })}
            className="px-3 py-1 rounded-lg bg-white border border-rose-200 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="p-8 rounded-xl border border-slate-200 bg-white text-center">
          <FiClock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-xs font-bold text-slate-700">No company activity recorded yet</p>
          <p className="text-[11px] text-slate-500 mt-1">
            Events will appear chronologically as company profile, contact, recruiter, and primary actions occur.
          </p>
        </div>
      ) : (
        <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-2 before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
          {items.map((item) => {
            const IconComp = CATEGORY_ICONS[item.event_category] || FiClock;
            const badgeStyle = CATEGORY_BADGES[item.event_category] || CATEGORY_BADGES.OTHER;
            const ts = item.event_timestamp
              ? new Date(item.event_timestamp).toLocaleString()
              : "—";

            return (
              <div
                key={item.id}
                className="relative bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-1.5"
              >
                <span className="absolute -left-[19px] top-4 w-5 h-5 rounded-full bg-white border border-slate-300 flex items-center justify-center text-[#3730a3]">
                  <IconComp className="w-3 h-3" />
                </span>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeStyle}`}>
                      {item.event_category}
                    </span>
                    <span className="text-xs font-extrabold text-slate-900">{item.title}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-medium">{ts}</span>
                </div>

                <p className="text-xs text-slate-700">{formatCompanyActivityMessage(item)}</p>

                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-slate-500">
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 font-semibold text-slate-700">
                    By: {item.actor?.name || item.actor?.role || "System"} ({item.actor?.role || "System"})
                  </span>
                  {item.target?.entity_type && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 font-semibold text-slate-600">
                      Entity: {item.target.entity_type}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {pagination.hasNextPage && pagination.nextCursor && (
            <div className="pt-2 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => fetchTimeline({ cursor: pagination.nextCursor, append: true })}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loadingMore ? "Loading more..." : "Load Older Activity"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CompanyActivityTimeline;
