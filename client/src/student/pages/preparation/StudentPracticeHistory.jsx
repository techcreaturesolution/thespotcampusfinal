import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

export default function StudentPracticeHistory() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedItem, setSelectedItem] = useState(null);

  // Filters & sorting
  const [activityType, setActivityType] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);

  async function loadHistory() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (activityType) params.set("activity_type", activityType);
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      if (sort) params.set("sort", sort);
      params.set("page", String(page));
      params.set("limit", "15");

      const res = await customFetch.get(`/practice-history/student?${params.toString()}`);
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load practice history");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityType, statusFilter, sort, page]);

  function handleClearFilters() {
    setActivityType("");
    setStatusFilter("");
    setSearch("");
    setDateFrom("");
    setDateTo("");
    setSort("newest");
    setPage(1);
  }

  async function handleExport(format) {
    try {
      const params = new URLSearchParams();
      params.set("format", format);
      if (activityType) params.set("activity_type", activityType);
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      if (sort) params.set("sort", sort);

      const res = await customFetch.get(`/practice-history/student/export?${params.toString()}`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `student-practice-history.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error("Failed to export practice history");
    }
  }

  const summary = data?.summary || {};
  const items = data?.timeline?.items || [];
  const total = data?.timeline?.total || 0;
  const notifHistory = data?.notification_history || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Practice History</h1>
          <p className="text-sm text-slate-500">
            Complete chronological log of your tests, attempts, series, company mocks, campaigns, and assignments
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/dashboard/student/preparation/improvement-reports"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            View Improvement Reports →
          </Link>
          <button
            type="button"
            onClick={() => handleExport("xlsx")}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => handleExport("csv")}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Activities</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary.total_activities ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Test Attempts</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary.total_test_attempts ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Completed Tests</div>
          <div className="mt-1 text-xl font-bold text-indigo-600">{summary.total_completed_tests ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Assignments</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary.total_assignments_submitted ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Average Score</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary.average_score ?? 0}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Best Score</div>
          <div className="mt-1 text-xl font-bold text-emerald-700">{summary.best_score ?? 0}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <input
          type="text"
          placeholder="Search title or company..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        />
        <select
          value={activityType}
          onChange={(e) => {
            setActivityType(e.target.value);
            setPage(1);
          }}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="">All Activity Types</option>
          <option value="EXAM_ATTEMPT">Exam Attempts</option>
          <option value="COMPANY_MOCK">Company Mocks</option>
          <option value="TEST_SERIES">Test Series</option>
          <option value="SCHEDULED_PRACTICE">Scheduled Tests</option>
          <option value="MOCK_CAMPAIGN">Mock Campaigns</option>
          <option value="ASSIGNMENT">Assignments</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="SCHEDULED">Scheduled</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="MISSED">Missed</option>
          <option value="EVALUATED">Evaluated</option>
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="highest_score">Highest Score</option>
          <option value="lowest_score">Lowest Score</option>
        </select>
        <button
          type="button"
          onClick={loadHistory}
          className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
        >
          Apply
        </button>
        <button
          type="button"
          onClick={handleClearFilters}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
        >
          Clear
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Timeline List */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-base font-semibold text-slate-900">
          Historical Timeline ({total})
        </h2>
        {loading ? (
          <p className="text-xs text-slate-500">Loading practice history...</p>
        ) : items.length === 0 ? (
          <p className="text-xs text-slate-500">No historical practice records match your filters.</p>
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{item.title}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                      {item.activity_type}
                    </span>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                      {item.status}
                    </span>
                    {item.attempt_number && (
                      <span className="text-[11px] text-slate-500">Attempt #{item.attempt_number}</span>
                    )}
                  </div>
                  <div className="mt-1 text-slate-500">
                    {item.company_name ? `${item.company_name} · ` : ""}
                    Date: {item.activity_date ? new Date(item.activity_date).toLocaleString() : "—"}
                    {item.score !== null && ` · Score: ${item.score}/${item.total_marks ?? "-"}`}
                    {item.accuracy !== null && ` · Accuracy: ${item.accuracy}%`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className="rounded border border-slate-200 px-2.5 py-1 text-slate-700 hover:bg-slate-50"
                  >
                    Details
                  </button>
                  <Link
                    to={item.action_link}
                    className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700 hover:bg-indigo-100"
                  >
                    Open
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {total > 15 && (
          <div className="mt-4 flex items-center justify-end gap-2 text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-200 px-3 py-1 disabled:opacity-50"
            >
              Prev
            </button>
            <span>Page {page}</span>
            <button
              type="button"
              disabled={page * 15 >= total}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-200 px-3 py-1 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* Detail Panel */}
      {selectedItem && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Record Details — {selectedItem.title}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <div>Type: {selectedItem.activity_type}</div>
            <div>Status: {selectedItem.status}</div>
            <div>Attempt #: {selectedItem.attempt_number ?? "—"}</div>
            <div>
              Score: {selectedItem.score !== null ? `${selectedItem.score}/${selectedItem.total_marks ?? "-"}` : "Not published"}
            </div>
          </div>
        </div>
      )}

      {/* Separate Notification History */}
      {notifHistory.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">
            Test Scheduling Notification History (Informational Only)
          </h2>
          <div className="space-y-1.5 text-xs text-slate-600">
            {notifHistory.slice(0, 6).map((n) => (
              <div key={n.id} className="flex items-center justify-between rounded bg-slate-50 p-2">
                <span>
                  <strong className="text-slate-800">{n.title}:</strong> {n.message}
                </span>
                <span className="text-[11px] text-slate-400">
                  {n.created_at ? new Date(n.created_at).toLocaleDateString() : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
