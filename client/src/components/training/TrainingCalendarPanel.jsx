import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCalendar, FiCheckCircle, FiPlus, FiXCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const EVENT_TYPES = [
  "TRAINING_SESSION",
  "PRACTICAL_LAB",
  "WORKSHOP",
  "SEMINAR",
  "GUEST_LECTURE",
  "ORIENTATION",
  "REVIEW",
  "MILESTONE",
  "HOLIDAY",
];

const TrainingCalendarPanel = ({ userRole = "TPO" }) => {
  const [viewMode, setViewMode] = useState("agenda");
  const [anchorDate, setAnchorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [events, setEvents] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [batches, setBatches] = useState([]);
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const [form, setForm] = useState({
    title: "",
    event_type: "TRAINING_SESSION",
    program_id: "",
    batch_id: "",
    start_datetime: "",
    end_datetime: "",
    venue: "",
    meeting_link: "",
    frequency: "NONE",
  });

  const loadCalendar = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (typeFilter) qs.set("event_type", typeFilter);
      if (search.trim()) qs.set("search", search.trim());
      const [evRes, pRes] = await Promise.all([
        customFetch.get(`/training/calendar/events?${qs.toString()}`).catch(() => ({ data: { events: [] } })),
        customFetch.get("/training/programs").catch(() => ({ data: { programs: [] } })),
      ]);
      setEvents(evRes.data?.events || []);
      const progs = pRes.data?.programs || [];
      setPrograms(progs);
      if (!form.program_id && progs[0]?._id) {
        setForm((f) => ({ ...f, program_id: progs[0]._id }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalendar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFilter]);

  useEffect(() => {
    if (!form.program_id) {
      setBatches([]);
      return;
    }
    customFetch
      .get(`/training/programs/${form.program_id}/batches`)
      .then((res) => setBatches(res.data?.batches || []))
      .catch(() => setBatches([]));
  }, [form.program_id]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/training/calendar/events", {
        ...form,
        recurrence_rule: { frequency: form.frequency },
      });
      toast.success("Training event scheduled");
      setShowCreate(false);
      setForm((f) => ({ ...f, title: "", start_datetime: "", end_datetime: "" }));
      await loadCalendar();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to schedule event");
    }
  };

  const handleEventAction = async (eventId, action) => {
    try {
      await customFetch.post(`/training/calendar/events/${eventId}/${action}`, {});
      toast.success(`Event ${action} completed`);
      await loadCalendar();
    } catch (err) {
      toast.error(err?.response?.data?.msg || `Failed to ${action} event`);
    }
  };

  const shiftDate = (days) => {
    const d = new Date(anchorDate);
    d.setDate(d.getDate() + days);
    setAnchorDate(d.toISOString().slice(0, 10));
  };

  const visibleEvents = events.filter((ev) => {
    const evDate = new Date(ev.start_datetime).toISOString().slice(0, 10);
    if (viewMode === "day") return evDate === anchorDate;
    if (viewMode === "week") {
      const a = new Date(anchorDate).getTime();
      const t = new Date(evDate).getTime();
      return Math.abs(t - a) <= 3 * 86400000;
    }
    if (viewMode === "month") return evDate.slice(0, 7) === anchorDate.slice(0, 7);
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiCalendar className="text-indigo-600" /> Training Calendar ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Unified schedule for training sessions, workshops, assignment deadlines, and assessments (Asia/Kolkata).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
        >
          <FiPlus /> {showCreate ? "Close Form" : "Schedule Event"}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex gap-1.5">
          {["day", "week", "month", "agenda"].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`px-3 py-1 rounded-lg font-semibold capitalize ${
                viewMode === m ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => shiftDate(-1)} className="px-2 py-1 rounded bg-slate-100">Prev</button>
          <input
            type="date"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            className="px-2 py-1 rounded border border-slate-200"
          />
          <button type="button" onClick={() => setAnchorDate(new Date().toISOString().slice(0, 10))} className="px-2 py-1 rounded bg-slate-100">Today</button>
          <button type="button" onClick={() => shiftDate(1)} className="px-2 py-1 rounded bg-slate-100">Next</button>
        </div>
        <div className="flex gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2 py-1 rounded border border-slate-200 bg-white"
          >
            <option value="">All Types</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>{t.replace(/_/g, " ")}</option>
            ))}
            <option value="ASSIGNMENT_DEADLINE">Assignment Deadline</option>
            <option value="TRAINING_ASSESSMENT">Training Assessment</option>
          </select>
          <input
            type="text"
            placeholder="Search events..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadCalendar()}
            className="px-2 py-1 rounded border border-slate-200 bg-white"
          />
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Event Title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <select
              value={form.event_type}
              onChange={(e) => setForm((f) => ({ ...f, event_type: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              {EVENT_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, " ")}</option>
              ))}
            </select>
            <select
              value={form.program_id}
              onChange={(e) => setForm((f) => ({ ...f, program_id: e.target.value, batch_id: "" }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              <option value="">Select Program</option>
              {programs.map((p) => (
                <option key={p._id} value={p._id}>{p.title}</option>
              ))}
            </select>
            <select
              value={form.batch_id}
              onChange={(e) => setForm((f) => ({ ...f, batch_id: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              <option value="">Select Batch</option>
              {batches.map((b) => (
                <option key={b._id} value={b._id}>{b.batch_name} ({b.batch_code})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <input
              type="datetime-local"
              required
              value={form.start_datetime}
              onChange={(e) => setForm((f) => ({ ...f, start_datetime: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <input
              type="datetime-local"
              required
              value={form.end_datetime}
              onChange={(e) => setForm((f) => ({ ...f, end_datetime: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <input
              type="text"
              placeholder="Venue / Lab"
              value={form.venue}
              onChange={(e) => setForm((f) => ({ ...f, venue: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <select
              value={form.frequency}
              onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              <option value="NONE">One-time</option>
              <option value="DAILY">Daily Recurrence</option>
              <option value="WEEKLY">Weekly Recurrence</option>
            </select>
            <button type="submit" className="px-4 py-2 rounded bg-emerald-600 text-white font-bold">
              Save Event
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-xs text-slate-500">Loading calendar events...</div>
      ) : visibleEvents.length === 0 ? (
        <div className="text-xs text-slate-500">No training events in this view.</div>
      ) : (
        <div className="space-y-2 text-xs">
          {visibleEvents.map((ev) => (
            <div key={`${ev.source}_${ev.id}`} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">
                  {ev.title}{" "}
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                    {ev.event_type}
                  </span>
                </div>
                <div className="text-slate-500">
                  {new Date(ev.start_datetime).toLocaleString()} — {new Date(ev.end_datetime).toLocaleTimeString()} · Status: <b>{ev.event_status}</b>
                  {ev.venue ? ` · Venue: ${ev.venue}` : ""}
                </div>
              </div>
              {ev.source === "CALENDAR_EVENT" && !["CANCELLED", "COMPLETED"].includes(ev.event_status) && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleEventAction(ev.id, "complete")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                  >
                    <FiCheckCircle /> Complete
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEventAction(ev.id, "cancel")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white font-semibold"
                  >
                    <FiXCircle /> Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TrainingCalendarPanel;
