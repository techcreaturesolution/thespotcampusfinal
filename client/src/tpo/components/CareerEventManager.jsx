import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCalendar, FiPlus, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const CareerEventManager = () => {
  const [events, setEvents] = useState([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("CAREER_FAIR");
  const [eventDate, setEventDate] = useState("");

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

  const handleCreate = async () => {
    if (!title.trim()) return toast.error("Title is required");
    try {
      await customFetch.post("/career-events", { title, category, event_date: eventDate || new Date().toISOString() });
      setTitle("");
      toast.success("Career event created as DRAFT");
      loadEvents();
    } catch {
      toast.error("Failed to create career event");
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

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
          <FiCalendar className="text-indigo-600" /> Career Event Management
        </h3>
        <button type="button" onClick={loadEvents} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
          <FiRefreshCw /> Refresh
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Event Title" className="border border-slate-200 rounded-lg px-2.5 py-1.5" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
          <option value="CAREER_FAIR">CAREER_FAIR</option>
          <option value="TECHNICAL_WORKSHOP">TECHNICAL_WORKSHOP</option>
          <option value="GUEST_LECTURE">GUEST_LECTURE</option>
          <option value="MOCK_INTERVIEW_EVENT">MOCK_INTERVIEW_EVENT</option>
        </select>
        <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5" />
        <button type="button" onClick={handleCreate} className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold">
          <FiPlus /> Create Event
        </button>
      </div>
      <div className="space-y-1.5">
        {events.map((ev) => (
          <div key={ev._id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
            <span className="font-semibold text-slate-800">{ev.title} ({ev.category}) — {ev.status}</span>
            <div className="flex items-center gap-1.5">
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
    </div>
  );
};

export default CareerEventManager;
