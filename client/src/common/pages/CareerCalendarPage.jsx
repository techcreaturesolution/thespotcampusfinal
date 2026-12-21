import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FiCalendar,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiExternalLink,
  FiMapPin,
  FiPlus,
  FiX,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const CATEGORIES = [
  { id: "ALL", label: "All", chip: "bg-slate-100 text-slate-700" },
  { id: "DEADLINE", label: "Deadlines", chip: "bg-amber-100 text-amber-800" },
  { id: "DRIVE", label: "Drives", chip: "bg-sky-100 text-sky-800" },
  { id: "TEST", label: "Tests", chip: "bg-indigo-100 text-indigo-800" },
  { id: "CODING", label: "Coding", chip: "bg-purple-100 text-purple-800" },
  { id: "INTERVIEW", label: "Interviews", chip: "bg-violet-100 text-violet-800" },
  { id: "TRAINING", label: "Training", chip: "bg-teal-100 text-teal-800" },
  { id: "EVENT", label: "Events", chip: "bg-emerald-100 text-emerald-800" },
  { id: "REMINDER", label: "Reminders", chip: "bg-rose-100 text-rose-800" },
];

const CAT_STYLE = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.chip]));

function startOfDay(d) {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export default function CareerCalendarPage() {
  const [view, setView] = useState("month");
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [category, setCategory] = useState("ALL");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedEvent, setSelectedEvent] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    title: "",
    category: "REMINDER",
    start_at: "",
    end_at: "",
    venue: "",
    meeting_url: "",
    description: "",
    reminder_minutes: 30,
  });

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category !== "ALL") params.set("category", category);
      const { data } = await customFetch.get(`/career-calendar?${params.toString()}`);
      setEvents(Array.isArray(data?.events) ? data.events : []);
    } catch {
      toast.error("Failed to load career calendar events");
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const navigatePeriod = (dir) => {
    const next = new Date(cursorDate);
    if (view === "month") next.setMonth(next.getMonth() + dir);
    else if (view === "week") next.setDate(next.getDate() + dir * 7);
    else next.setDate(next.getDate() + dir);
    setCursorDate(next);
  };

  const monthGridDays = useMemo(() => {
    const first = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const startOffset = first.getDay();
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - startOffset);
    return Array.from({ length: 42 }, (_, idx) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + idx);
      return d;
    });
  }, [cursorDate]);

  const weekDays = useMemo(() => {
    const d = startOfDay(cursorDate);
    d.setDate(d.getDate() - d.getDay());
    return Array.from({ length: 7 }, (_, idx) => {
      const copy = new Date(d);
      copy.setDate(d.getDate() + idx);
      return copy;
    });
  }, [cursorDate]);

  const dayEvents = useMemo(() => {
    return events.filter((ev) => sameDay(new Date(ev.start_at), cursorDate));
  }, [events, cursorDate]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/career-calendar", createForm);
      toast.success("Calendar event added");
      setShowCreate(false);
      setCreateForm({
        title: "",
        category: "REMINDER",
        start_at: "",
        end_at: "",
        venue: "",
        meeting_url: "",
        description: "",
        reminder_minutes: 30,
      });
      loadEvents();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create event");
    }
  };

  const handleReschedule = async () => {
    if (!selectedEvent?.editable || !rescheduleDate) return;
    try {
      await customFetch.patch(`/career-calendar/${selectedEvent.id}/reschedule`, {
        start_at: rescheduleDate,
      });
      toast.success("Event rescheduled");
      setSelectedEvent(null);
      setRescheduleDate("");
      loadEvents();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to reschedule event");
    }
  };

  const handleCancel = async () => {
    if (!selectedEvent?.editable) return;
    try {
      await customFetch.patch(`/career-calendar/${selectedEvent.id}/cancel`, {
        reason: "Cancelled by user",
      });
      toast.success("Event cancelled");
      setSelectedEvent(null);
      loadEvents();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to cancel event");
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5 text-xs">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#3730a3] via-indigo-700 to-sky-700 p-6 text-white shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2.5">
            <FiCalendar /> Unified Career Calendar
          </h1>
          <p className="text-indigo-100 mt-1">
            Track job deadlines, placement drives, tests, coding contests, interviews, training, and events in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="px-4 py-2.5 rounded-xl bg-white text-[#3730a3] font-extrabold inline-flex items-center gap-1.5 shadow-sm hover:bg-indigo-50"
        >
          <FiPlus /> Add Reminder / Event
        </button>
      </div>

      {/* Controls: View Switcher & Period Navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigatePeriod(-1)}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50"
            aria-label="Previous"
          >
            <FiChevronLeft />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(new Date())}
            className="px-3 py-1.5 rounded-xl border border-slate-200 font-bold hover:bg-slate-50"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => navigatePeriod(1)}
            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50"
            aria-label="Next"
          >
            <FiChevronRight />
          </button>
          <span className="ml-2 text-sm font-extrabold text-slate-900">
            {cursorDate.toLocaleDateString(undefined, {
              month: "long",
              year: "numeric",
              ...(view === "day" ? { day: "numeric" } : {}),
            })}
          </span>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          {[
            { id: "month", label: "Month" },
            { id: "week", label: "Week" },
            { id: "day", label: "Day" },
            { id: "agenda", label: "Agenda" },
          ].map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={`px-3 py-1.5 rounded-lg font-bold transition ${
                view === v.id
                  ? "bg-[#3730a3] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {/* Category Filter Chips */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id)}
            className={`px-3 py-1.5 rounded-xl font-bold border transition ${
              category === c.id
                ? "bg-[#3730a3] text-white border-[#3730a3]"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Calendar Views */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500">
          Loading calendar events...
        </div>
      ) : view === "month" ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center font-extrabold text-slate-500 py-2">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {monthGridDays.map((day, idx) => {
              const inMonth = day.getMonth() === cursorDate.getMonth();
              const isToday = sameDay(day, new Date());
              const dayItems = events.filter((ev) => sameDay(new Date(ev.start_at), day));
              return (
                <div
                  key={idx}
                  className={`min-h-[104px] p-2 space-y-1 ${
                    inMonth ? "bg-white" : "bg-slate-50/60 text-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-bold ${
                        isToday ? "bg-[#3730a3] text-white" : ""
                      }`}
                    >
                      {day.getDate()}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {dayItems.slice(0, 3).map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => {
                          setSelectedEvent(ev);
                          setRescheduleDate(
                            ev.start_at ? new Date(ev.start_at).toISOString().slice(0, 16) : "",
                          );
                        }}
                        className={`w-full text-left px-1.5 py-0.5 rounded text-[10px] font-bold truncate ${
                          CAT_STYLE[ev.category] || CAT_STYLE.REMINDER
                        } ${ev.status === "CANCELLED" ? "line-through opacity-60" : ""}`}
                      >
                        {ev.title}
                      </button>
                    ))}
                    {dayItems.length > 3 && (
                      <div className="text-[10px] font-bold text-indigo-600 pl-1">
                        +{dayItems.length - 3} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : view === "week" ? (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((day, idx) => {
            const dayItems = events.filter((ev) => sameDay(new Date(ev.start_at), day));
            const isToday = sameDay(day, new Date());
            return (
              <div
                key={idx}
                className={`bg-white rounded-2xl border p-3 space-y-2 min-h-[220px] ${
                  isToday ? "border-[#3730a3]" : "border-slate-200"
                }`}
              >
                <div className="border-b border-slate-100 pb-2 flex items-center justify-between">
                  <span className="font-extrabold text-slate-800">
                    {day.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}
                  </span>
                  {isToday && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-[#3730a3]">
                      Today
                    </span>
                  )}
                </div>
                {dayItems.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No events</p>
                ) : (
                  dayItems.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      className={`w-full text-left p-2 rounded-xl text-[11px] font-bold block ${
                        CAT_STYLE[ev.category] || CAT_STYLE.REMINDER
                      }`}
                    >
                      <div className="truncate">{ev.title}</div>
                      <div className="text-[10px] opacity-80 mt-0.5">
                        {new Date(ev.start_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </div>
      ) : view === "day" ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900">
            Schedule for {cursorDate.toDateString()} ({dayEvents.length})
          </h2>
          {dayEvents.length === 0 ? (
            <p className="text-slate-400 py-6 text-center">No events scheduled for this day.</p>
          ) : (
            <div className="space-y-2.5">
              {dayEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEvent(ev)}
                  className="w-full text-left p-3.5 rounded-xl border border-slate-200 hover:border-indigo-300 flex items-center justify-between gap-3"
                >
                  <div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${CAT_STYLE[ev.category]}`}>
                      {ev.category}
                    </span>
                    <p className="text-sm font-bold text-slate-900 mt-1">{ev.title}</p>
                    {ev.description && <p className="text-slate-500 mt-0.5">{ev.description}</p>}
                  </div>
                  <span className="text-slate-600 font-bold shrink-0">
                    {new Date(ev.start_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Agenda View */
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900">
            Upcoming Agenda ({events.length})
          </h2>
          {events.length === 0 ? (
            <p className="text-slate-400 py-8 text-center">No career events found.</p>
          ) : (
            <div className="space-y-2.5">
              {events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEvent(ev)}
                  className="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-300 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${CAT_STYLE[ev.category]}`}>
                        {ev.category}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500">{ev.status}</span>
                    </div>
                    <p className={`text-sm font-extrabold text-slate-900 ${ev.status === "CANCELLED" ? "line-through opacity-60" : ""}`}>
                      {ev.title}
                    </p>
                    {ev.description && <p className="text-slate-500">{ev.description}</p>}
                  </div>
                  <div className="text-right text-slate-600 font-semibold shrink-0">
                    <div className="inline-flex items-center gap-1">
                      <FiClock /> {new Date(ev.start_at).toLocaleString()}
                    </div>
                    {ev.venue && (
                      <div className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-end gap-1">
                        <FiMapPin /> {ev.venue}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Event Detail / Reschedule / Cancel Modal */}
      {selectedEvent && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${CAT_STYLE[selectedEvent.category]}`}>
                  {selectedEvent.category}
                </span>
                <h3 className="text-lg font-extrabold text-slate-900 mt-1">{selectedEvent.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <FiX />
              </button>
            </div>

            <div className="space-y-1.5 text-slate-600">
              <p><strong>When:</strong> {new Date(selectedEvent.start_at).toLocaleString()}</p>
              <p><strong>Status:</strong> {selectedEvent.status}</p>
              {selectedEvent.venue && <p><strong>Venue / Mode:</strong> {selectedEvent.venue}</p>}
              {selectedEvent.description && <p><strong>Details:</strong> {selectedEvent.description}</p>}
              {selectedEvent.meeting_url && (
                <a
                  href={selectedEvent.meeting_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#3730a3] font-bold hover:underline"
                >
                  Join Link <FiExternalLink />
                </a>
              )}
            </div>

            {selectedEvent.editable && selectedEvent.status !== "CANCELLED" && (
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reschedule Date &amp; Time</label>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300"
                    />
                    <button
                      type="button"
                      onClick={handleReschedule}
                      className="px-3 py-1.5 rounded-xl bg-[#3730a3] text-white font-bold"
                    >
                      Reschedule
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-full py-2 rounded-xl border border-rose-200 text-rose-700 font-bold hover:bg-rose-50"
                >
                  Cancel Event
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Event Modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Add Career Reminder / Event</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <FiX />
              </button>
            </div>
            <input
              type="text"
              required
              placeholder="Title *"
              value={createForm.title}
              onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={createForm.category}
                onChange={(e) => setCreateForm((f) => ({ ...f, category: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              >
                {CATEGORIES.filter((c) => c.id !== "ALL").map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                placeholder="Reminder (mins)"
                value={createForm.reminder_minutes}
                onChange={(e) => setCreateForm((f) => ({ ...f, reminder_minutes: Number(e.target.value) }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Start Date &amp; Time *</label>
              <input
                type="datetime-local"
                required
                value={createForm.start_at}
                onChange={(e) => setCreateForm((f) => ({ ...f, start_at: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <input
              type="text"
              placeholder="Venue / Online (optional)"
              value={createForm.venue}
              onChange={(e) => setCreateForm((f) => ({ ...f, venue: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <textarea
              rows={2}
              placeholder="Description (optional)"
              value={createForm.description}
              onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-indigo-800"
            >
              Save to Career Calendar
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
