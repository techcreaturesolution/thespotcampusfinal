import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

const RECURRENCE_TYPES = [
  { value: "NONE", label: "One-time" },
  { value: "DAILY", label: "Daily" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "WEEKDAYS", label: "Weekdays (Mon–Fri)" },
  { value: "CUSTOM_DATES", label: "Custom Dates" },
];

export default function ScheduledPracticeManager() {
  const [schedules, setSchedules] = useState([]);
  const [calendarSessions, setCalendarSessions] = useState([]);
  const [viewMode, setViewMode] = useState("list");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  // Create form state
  const [title, setTitle] = useState("");
  const [mockTestId, setMockTestId] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [recurrenceType, setRecurrenceType] = useState("NONE");
  const [occurrenceCount, setOccurrenceCount] = useState(3);
  const [customDatesInput, setCustomDatesInput] = useState("");
  const [registrationRequired, setRegistrationRequired] = useState(false);
  const [allowLateEntry, setAllowLateEntry] = useState(false);
  const [graceMinutes, setGraceMinutes] = useState(10);

  // Conflicts / Analytics / Bulk Registration
  const [conflicts, setConflicts] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [bulkStudentIds, setBulkStudentIds] = useState("");
  const [selectedSchedule, setSelectedSchedule] = useState(null);

  async function loadSchedules() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/scheduled-practice?${params.toString()}`);
      setSchedules(data.schedules || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load scheduled practice tests");
    } finally {
      setLoading(false);
    }
  }

  async function loadCalendar() {
    setLoading(true);
    setError("");
    try {
      const { data } = await customFetch.get("/scheduled-practice/calendar");
      setCalendarSessions(data.events || data.sessions || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load calendar sessions");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (viewMode === "calendar") {
      loadCalendar();
    } else {
      loadSchedules();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, statusFilter]);

  async function handleCheckConflicts() {
    if (!startAt || !endAt) {
      setError("Select start and end date/time before checking conflicts");
      return;
    }
    setError("");
    try {
      const { data } = await customFetch.post("/scheduled-practice/conflicts", {
        start_at: startAt,
        end_at: endAt,
      });
      setConflicts(data);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to check conflicts");
    }
  }

  async function handleCreateSchedule(e) {
    e.preventDefault();
    setError("");
    try {
      const customDates = customDatesInput
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);

      await customFetch.post("/scheduled-practice", {
        title,
        mock_test_id: mockTestId,
        start_at: startAt,
        end_at: endAt,
        duration_minutes: Number(durationMinutes),
        registration_required: registrationRequired,
        allow_late_entry: allowLateEntry,
        late_entry_grace_minutes: allowLateEntry ? Number(graceMinutes) : 0,
        recurrence: {
          type: recurrenceType,
          occurrence_count: recurrenceType === "NONE" ? 1 : Number(occurrenceCount),
          custom_dates: recurrenceType === "CUSTOM_DATES" ? customDates : [],
        },
      });
      setTitle("");
      setMockTestId("");
      setConflicts(null);
      if (viewMode === "calendar") await loadCalendar();
      else await loadSchedules();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to create scheduled test");
    }
  }

  async function handlePublish(scheduleId) {
    try {
      await customFetch.post(`/scheduled-practice/${scheduleId}/publish`);
      await loadSchedules();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to publish schedule");
    }
  }

  async function handleCancel(scheduleId) {
    try {
      await customFetch.post(`/scheduled-practice/${scheduleId}/cancel`, {
        reason: "Cancelled by coordinator",
      });
      await loadSchedules();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to cancel schedule");
    }
  }

  async function handleDuplicate(scheduleId) {
    try {
      await customFetch.post(`/scheduled-practice/${scheduleId}/duplicate`);
      await loadSchedules();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to duplicate schedule");
    }
  }

  async function handleDispatchReminders(scheduleId) {
    try {
      await customFetch.post(`/scheduled-practice/${scheduleId}/reminders/dispatch`);
      await loadSchedules();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to dispatch reminders");
    }
  }

  async function handleViewAnalytics(schedule) {
    setSelectedSchedule(schedule);
    try {
      const { data } = await customFetch.get(`/scheduled-practice/${schedule._id}/analytics`);
      setAnalytics(data.analytics || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load schedule analytics");
    }
  }

  async function handleBulkRegister(e) {
    e.preventDefault();
    if (!selectedSchedule) return;
    const studentIds = bulkStudentIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!studentIds.length) return;
    try {
      await customFetch.post(`/scheduled-practice/${selectedSchedule._id}/register/bulk`, {
        student_ids: studentIds,
      });
      setBulkStudentIds("");
      await handleViewAnalytics(selectedSchedule);
    } catch (err) {
      setError(err?.response?.data?.msg || "Bulk registration failed");
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Scheduled Practice Tests</h2>
          <p className="text-xs text-slate-500">
            Schedule single or recurring mock practice tests with registration, reminders, and conflict checks
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              viewMode === "list"
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            List View
          </button>
          <button
            type="button"
            onClick={() => setViewMode("calendar")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              viewMode === "calendar"
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            Calendar View
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Create Schedule Form */}
      <form
        onSubmit={handleCreateSchedule}
        className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-4 md:grid-cols-4"
      >
        <input
          type="text"
          required
          placeholder="Schedule Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          required
          placeholder="Mock Test ID"
          value={mockTestId}
          onChange={(e) => setMockTestId(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="datetime-local"
          required
          value={startAt}
          onChange={(e) => setStartAt(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="datetime-local"
          required
          value={endAt}
          onChange={(e) => setEndAt(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          value={durationMinutes}
          onChange={(e) => setDurationMinutes(e.target.value)}
          placeholder="Duration (min)"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <select
          value={recurrenceType}
          onChange={(e) => setRecurrenceType(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        >
          {RECURRENCE_TYPES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        {recurrenceType !== "NONE" && recurrenceType !== "CUSTOM_DATES" && (
          <input
            type="number"
            min={1}
            max={50}
            value={occurrenceCount}
            onChange={(e) => setOccurrenceCount(e.target.value)}
            placeholder="Occurrences"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
          />
        )}
        {recurrenceType === "CUSTOM_DATES" && (
          <input
            type="text"
            value={customDatesInput}
            onChange={(e) => setCustomDatesInput(e.target.value)}
            placeholder="ISO dates comma-separated"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
          />
        )}

        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={registrationRequired}
            onChange={(e) => setRegistrationRequired(e.target.checked)}
          />
          Registration Required
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={allowLateEntry}
            onChange={(e) => setAllowLateEntry(e.target.checked)}
          />
          Allow Late Entry
        </label>
        {allowLateEntry && (
          <input
            type="number"
            min={1}
            value={graceMinutes}
            onChange={(e) => setGraceMinutes(e.target.value)}
            placeholder="Grace (min)"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
          />
        )}

        <div className="flex items-center gap-2 md:col-span-4">
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Create Schedule
          </button>
          <button
            type="button"
            onClick={handleCheckConflicts}
            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
          >
            Check Conflicts
          </button>
          {conflicts && (
            <span className="text-xs text-slate-600">
              {conflicts.has_conflicts
                ? `${conflicts.conflicts.length} overlapping schedule(s) found`
                : "No schedule conflicts detected"}
            </span>
          )}
        </div>
      </form>

      {/* Filters */}
      {viewMode === "list" && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Search schedules..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ONGOING">Ongoing</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <button
            type="button"
            onClick={loadSchedules}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">Loading scheduled practice data...</p>
      ) : viewMode === "calendar" ? (
        <div className="space-y-2">
          {calendarSessions.length === 0 ? (
            <p className="text-xs text-slate-500">No calendar sessions found.</p>
          ) : (
            calendarSessions.map((sess) => (
              <div
                key={sess._id}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-medium text-slate-800">
                    Session #{sess.occurrence_index || 1}
                  </span>{" "}
                  — {new Date(sess.start_at).toLocaleString()} to{" "}
                  {new Date(sess.end_at).toLocaleString()}
                </div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                  {sess.status}
                </span>
              </div>
            ))
          )}
        </div>
      ) : schedules.length === 0 ? (
        <p className="text-xs text-slate-500">No scheduled practice tests yet.</p>
      ) : (
        <div className="space-y-3">
          {schedules.map((sch) => (
            <div
              key={sch._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">{sch.title}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {sch.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Window: {new Date(sch.start_at).toLocaleString()} –{" "}
                  {new Date(sch.end_at).toLocaleString()} | Duration: {sch.duration_minutes}m
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {sch.status === "DRAFT" && (
                  <button
                    type="button"
                    onClick={() => handlePublish(sch._id)}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700"
                  >
                    Publish
                  </button>
                )}
                {sch.status !== "CANCELLED" && sch.status !== "COMPLETED" && (
                  <button
                    type="button"
                    onClick={() => handleCancel(sch._id)}
                    className="rounded bg-rose-600 px-2.5 py-1 text-xs text-white hover:bg-rose-700"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDuplicate(sch._id)}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => handleDispatchReminders(sch._id)}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Send Reminders
                </button>
                <button
                  type="button"
                  onClick={() => handleViewAnalytics(sch)}
                  className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
                >
                  Analytics / Bulk
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedSchedule && (
        <div className="mt-5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {selectedSchedule.title} — Participation & Bulk Registration
            </h3>
            <button
              type="button"
              onClick={() => {
                setSelectedSchedule(null);
                setAnalytics(null);
              }}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {analytics && (
            <div className="mb-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-5">
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Registered</div>
                <div className="font-semibold">{analytics.total_registered}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Completed</div>
                <div className="font-semibold">{analytics.students_completed}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Missed</div>
                <div className="font-semibold">{analytics.students_missed}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Participation</div>
                <div className="font-semibold">{analytics.participation_percentage}%</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Avg Score</div>
                <div className="font-semibold">{analytics.average_score ?? "—"}</div>
              </div>
            </div>
          )}
          <form onSubmit={handleBulkRegister} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={bulkStudentIds}
              onChange={(e) => setBulkStudentIds(e.target.value)}
              placeholder="Comma-separated Student IDs to register"
              className="flex-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Bulk Register
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
