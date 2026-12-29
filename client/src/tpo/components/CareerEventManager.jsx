import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiBarChart2, FiCalendar, FiPlus, FiRefreshCw, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const EVENT_CATEGORIES = [
  "CAREER_FAIR",
  "TECHNICAL_WORKSHOP",
  "GUEST_LECTURE",
  "MOCK_INTERVIEW_EVENT",
  "HACKATHON",
  "COMPETITION",
  "INDUSTRY_INTERACTION",
  "RESUME_BUILDING_WORKSHOP",
  "ALUMNI_INTERACTION",
];

const CareerEventManager = () => {
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({
    title: "",
    category: "CAREER_FAIR",
    event_date: "",
    registration_close_at: "",
    capacity: 100,
    venue: "",
    online_meeting_url: "",
    description: "",
  });
  const [detailModal, setDetailModal] = useState({
    open: false,
    event: null,
    registrations: [],
    report: null,
    loading: false,
  });

  const loadEvents = async () => {
    try {
      const { data } = await customFetch.get("/career-events");
      setEvents(data?.events || []);
    } catch {
      setEvents([]);
    }
  };

  useEffect(() => {
    loadEvents();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return toast.error("Title is required");
    try {
      await customFetch.post("/career-events", {
        ...form,
        title: form.title.trim(),
        event_date: form.event_date || new Date().toISOString(),
        registration_close_at: form.registration_close_at || undefined,
        capacity: Number(form.capacity) || 100,
      });
      setForm({
        title: "",
        category: "CAREER_FAIR",
        event_date: "",
        registration_close_at: "",
        capacity: 100,
        venue: "",
        online_meeting_url: "",
        description: "",
      });
      toast.success("Career event created as DRAFT");
      loadEvents();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create career event");
    }
  };

  const handleStatus = async (id, status) => {
    try {
      await customFetch.patch(`/career-events/${id}/status`, { status });
      toast.success(`Event ${status}`);
      loadEvents();
    } catch {
      toast.error("Failed to update status");
    }
  };

  const openDetails = async (ev) => {
    setDetailModal({ open: true, event: ev, registrations: [], report: null, loading: true });
    try {
      const [regRes, repRes] = await Promise.all([
        customFetch.get(`/career-events/${ev._id}/registrations`),
        customFetch.get(`/career-events/${ev._id}/reports`),
      ]);
      setDetailModal({
        open: true,
        event: ev,
        registrations: regRes.data?.registrations || [],
        report: repRes.data || null,
        loading: false,
      });
    } catch {
      toast.error("Failed to load event details");
      setDetailModal((p) => ({ ...p, loading: false }));
    }
  };

  const markAttendance = async (studentId, status) => {
    if (!detailModal.event) return;
    try {
      await customFetch.post(`/career-events/${detailModal.event._id}/attendance`, {
        records: [{ student_id: studentId, status }],
      });
      toast.success(`Marked ${status}`);
      openDetails(detailModal.event);
    } catch {
      toast.error("Failed to mark attendance");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
          <FiCalendar className="text-indigo-600" /> Career Event Management
        </h3>
        <button type="button" onClick={loadEvents} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
          <FiRefreshCw /> Refresh
        </button>
      </div>

      <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
        <input
          value={form.title}
          onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
          placeholder="Event Title *"
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
        <select
          value={form.category}
          onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        >
          {EVENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Event Date"
          value={form.event_date}
          onChange={(e) => setForm((p) => ({ ...p, event_date: e.target.value }))}
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
        <input
          type="date"
          aria-label="Registration Deadline"
          value={form.registration_close_at}
          onChange={(e) => setForm((p) => ({ ...p, registration_close_at: e.target.value }))}
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
        <input
          type="number"
          min={1}
          value={form.capacity}
          onChange={(e) => setForm((p) => ({ ...p, capacity: e.target.value }))}
          placeholder="Capacity"
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
        <input
          value={form.venue}
          onChange={(e) => setForm((p) => ({ ...p, venue: e.target.value }))}
          placeholder="Venue (e.g., Auditorium)"
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
        <input
          value={form.online_meeting_url}
          onChange={(e) => setForm((p) => ({ ...p, online_meeting_url: e.target.value }))}
          placeholder="Online Meeting URL"
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
        <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold">
          <FiPlus /> Create Event
        </button>
        <input
          value={form.description}
          onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
          placeholder="Event description..."
          className="md:col-span-4 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
        />
      </form>

      <div className="space-y-2">
        {events.map((ev) => (
          <div key={ev._id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-100">
            <div>
              <span className="font-semibold text-slate-800">{ev.title} ({ev.category}) — {ev.status}</span>
              <div className="text-[11px] text-slate-500">
                Date: {ev.event_date ? new Date(ev.event_date).toLocaleDateString() : "TBD"} · Capacity: {ev.capacity || 100} · Venue: {ev.venue || "Online"}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openDetails(ev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-700 font-bold"
              >
                <FiUsers /> Registrations & Report
              </button>
              {ev.status === "DRAFT" && (
                <button type="button" onClick={() => handleStatus(ev._id, "PUBLISHED")} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-bold">Publish</button>
              )}
              {ev.status === "PUBLISHED" && (
                <button type="button" onClick={() => handleStatus(ev._id, "CANCELLED")} className="px-2.5 py-1 rounded bg-rose-600 text-white font-bold">Cancel</button>
              )}
            </div>
          </div>
        ))}
      </div>

      {detailModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <FiBarChart2 className="text-indigo-600" /> {detailModal.event?.title} — Registrations & Outcome
              </h4>
              <button type="button" onClick={() => setDetailModal({ open: false, event: null, registrations: [], report: null, loading: false })} className="font-bold text-slate-500">
                Close
              </button>
            </div>
            {detailModal.report && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                {[
                  ["Total", detailModal.report.total_registrations],
                  ["Registered", detailModal.report.registered],
                  ["Waitlisted", detailModal.report.waitlisted],
                  ["Attended", detailModal.report.attended],
                  ["Absent", detailModal.report.absent],
                  ["Cancelled", detailModal.report.cancelled],
                ].map(([label, val]) => (
                  <div key={label} className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                    <div className="text-[10px] text-slate-500">{label}</div>
                    <div className="font-black text-slate-900">{val ?? 0}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {detailModal.loading ? (
                <p className="text-slate-500">Loading registrations...</p>
              ) : detailModal.registrations.length === 0 ? (
                <p className="text-slate-500">No registrations yet.</p>
              ) : (
                detailModal.registrations.map((r) => (
                  <div key={r._id} className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200">
                    <div>
                      <div className="font-semibold text-slate-800">Student: {String(r.student_id)}</div>
                      <div className="text-[11px] text-slate-500">Status: {r.status}</div>
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => markAttendance(r.student_id, "ATTENDED")} className="px-2 py-1 rounded bg-emerald-600 text-white font-bold">Attended</button>
                      <button type="button" onClick={() => markAttendance(r.student_id, "ABSENT")} className="px-2 py-1 rounded bg-amber-600 text-white font-bold">Absent</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CareerEventManager;
