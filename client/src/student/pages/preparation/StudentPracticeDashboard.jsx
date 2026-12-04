import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import customFetch from "../../../utils/customFetch";

export default function StudentPracticeDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("due_date");
  const [page, setPage] = useState(1);

  async function loadDashboard() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (typeFilter) params.set("activity_type", typeFilter);
      if (search.trim()) params.set("search", search.trim());
      if (sort) params.set("sort", sort);
      params.set("page", String(page));
      params.set("limit", "10");

      const res = await customFetch.get(`/student-practice/dashboard?${params.toString()}`);
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Student Practice Dashboard");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, typeFilter, sort, page]);

  const summary = data?.summary || {};
  const progress = data?.progress || {};
  const activities = data?.activities?.items || [];
  const totalActivities = data?.activities?.total || 0;
  const upcoming = data?.upcoming_practice || [];
  const continueList = data?.continue_practice || [];
  const perf = data?.performance_snapshot || null;
  const recommendations = data?.recommendations || [];
  const recentActivity = data?.recent_activity || [];
  const notifications = data?.notifications || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      {/* 1. Welcome Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Practice Dashboard</h1>
          <p className="text-sm text-slate-500">
            Centralized view of your test series, scheduled tests, company mocks, mock campaigns, and assignments
          </p>
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded bg-red-600 px-3 py-1 text-white"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <>
          {/* 2. Practice Summary Cards */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Link
              to="/dashboard/student/preparation/test-series"
              className="rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-300"
            >
              <div className="text-xs text-slate-500">Active Test Series</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary.active_test_series ?? 0}
              </div>
            </Link>
            <Link
              to="/dashboard/student/preparation/scheduled-tests"
              className="rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-300"
            >
              <div className="text-xs text-slate-500">Upcoming Scheduled</div>
              <div className="mt-1 text-xl font-bold text-indigo-600">
                {summary.upcoming_scheduled_tests ?? 0}
              </div>
            </Link>
            <Link
              to="/dashboard/student/preparation/company-mocks"
              className="rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-300"
            >
              <div className="text-xs text-slate-500">Company Mocks Attempted</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary.company_mocks_attempted ?? 0}
              </div>
            </Link>
            <Link
              to="/dashboard/student/preparation/assignments"
              className="rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-300"
            >
              <div className="text-xs text-slate-500">Pending Assignments</div>
              <div className="mt-1 text-xl font-bold text-rose-600">
                {summary.pending_assignments ?? 0}
              </div>
            </Link>
          </div>

          {/* 3. Progress Bar & Performance Snapshot */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-sm font-semibold text-slate-900">
                <span>Practice Completion Progress</span>
                <span>{progress.completion_percentage ?? 0}%</span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-indigo-600"
                  style={{ width: `${Math.min(100, progress.completion_percentage ?? 0)}%` }}
                />
              </div>
              <div className="mt-2 flex gap-4 text-xs text-slate-500">
                <span>Completed: {progress.completed ?? 0}</span>
                <span>In Progress: {progress.in_progress ?? 0}</span>
                <span>Pending: {progress.pending ?? 0}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Performance Snapshot</span>
                <Link
                  to="/dashboard/student/preparation/section-performance"
                  className="text-xs font-semibold text-indigo-600 hover:underline"
                >
                  View Detailed Performance →
                </Link>
              </div>
              {perf && perf.total_tests_attempted > 0 ? (
                <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-slate-500">Avg Score</div>
                    <div className="font-bold text-slate-900">{perf.average_score_pct}%</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Accuracy</div>
                    <div className="font-bold text-indigo-600">{perf.overall_accuracy}%</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Strongest</div>
                    <div className="font-bold text-emerald-700">
                      {perf.strongest_section || "—"}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  Attempt at least one assessment to view performance metrics.
                </p>
              )}
            </div>
          </div>

          {/* 4. Continue Practice & Upcoming */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Continue Practice</h2>
              {continueList.length === 0 ? (
                <p className="text-xs text-slate-500">No in-progress activities right now.</p>
              ) : (
                <div className="space-y-2">
                  {continueList.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{item.title}</div>
                        <div className="text-slate-500">{item.organization}</div>
                      </div>
                      <Link
                        to={item.action_link}
                        className="rounded bg-indigo-600 px-3 py-1 text-white hover:bg-indigo-700"
                      >
                        {item.action_label}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Upcoming Deadlines & Schedule
              </h2>
              {upcoming.length === 0 ? (
                <p className="text-xs text-slate-500">No upcoming deadlines found.</p>
              ) : (
                <div className="space-y-2">
                  {upcoming.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 p-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{item.title}</div>
                        <div className="text-slate-500">
                          Due: {new Date(item.due_date).toLocaleString()}
                        </div>
                      </div>
                      <Link
                        to={item.action_link}
                        className="font-semibold text-indigo-600 hover:underline"
                      >
                        {item.action_label}
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 5. Unified My Practice Activities */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                My Practice Activities ({totalActivities})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Search activities..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                />
                <select
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <option value="">All Types</option>
                  <option value="TEST_SERIES">Test Series</option>
                  <option value="SCHEDULED_PRACTICE">Scheduled Tests</option>
                  <option value="COMPANY_MOCK">Company Mocks</option>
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
                  <option value="upcoming">Upcoming</option>
                  <option value="active">Active</option>
                  <option value="in_progress">In Progress</option>
                  <option value="pending">Pending</option>
                  <option value="completed">Completed</option>
                  <option value="overdue">Overdue</option>
                </select>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <option value="due_date">Sort by Due Date</option>
                  <option value="title">Sort by Title</option>
                </select>
                <button
                  type="button"
                  onClick={loadDashboard}
                  className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs text-white"
                >
                  Filter
                </button>
              </div>
            </div>

            {activities.length === 0 ? (
              <p className="text-xs text-slate-500">
                No matching practice activities found. Explore Mock Tests or Test Series to begin.
              </p>
            ) : (
              <div className="space-y-2">
                {activities.map((act) => (
                  <div
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{act.title}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          {act.activity_type}
                        </span>
                        <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                          {act.status.toUpperCase()}
                        </span>
                      </div>
                      <div className="mt-1 text-slate-500">
                        {act.organization}
                        {act.due_date ? ` · Due: ${new Date(act.due_date).toLocaleDateString()}` : ""}
                        {act.best_score !== null ? ` · Best Score: ${act.best_score}` : ""}
                      </div>
                    </div>
                    <Link
                      to={act.action_link}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-3 py-1 font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      {act.action_label}
                    </Link>
                  </div>
                ))}
              </div>
            )}

            {totalActivities > 10 && (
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
                  disabled={page * 10 >= totalActivities}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded border border-slate-200 px-3 py-1 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            )}
          </div>

          {/* 6. Recommendations, Recent Activity & Notifications */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Recommended Practice</h2>
              {recommendations.length === 0 ? (
                <p className="text-xs text-slate-500">No recommendations right now.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {recommendations.slice(0, 4).map((r, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-slate-700">{r.message}</span>
                      <Link to={r.link} className="font-semibold text-indigo-600 hover:underline">
                        Go →
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Recent Activity</h2>
              {recentActivity.length === 0 ? (
                <p className="text-xs text-slate-500">No recent practice events yet.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {recentActivity.slice(0, 5).map((ev, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2">
                      <span className="text-slate-700">{ev.event_title}</span>
                      <span className="font-semibold text-emerald-700">{ev.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Practice Notifications</h2>
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-500">No unread practice notifications.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {notifications.slice(0, 5).map((n, idx) => (
                    <li key={n._id || idx} className="rounded bg-slate-50 p-2 text-slate-700">
                      <div className="font-semibold">{n.title}</div>
                      <div className="text-slate-500">{n.message}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
