import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCalendar, FiCheckCircle, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentCareerEvents = () => {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadEvents = async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await customFetch.get("/career-events");
      setEvents(data?.events || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Career Events");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEvents();
  }, []);

  const handleRegister = async (eventId) => {
    try {
      const { data } = await customFetch.post(`/career-events/${eventId}/register`);
      toast.success(`Registration status: ${data?.registration?.status || "REGISTERED"}`);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to register");
    }
  };

  const handleCancel = async (eventId) => {
    try {
      await customFetch.delete(`/career-events/${eventId}/register`);
      toast.success("Registration cancelled");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to cancel registration");
    }
  };

  if (loading) return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading Career Events...</div>;
  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadEvents} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiCalendar className="text-indigo-600" /> Career Events & Workshops
          </h1>
          <p className="text-slate-500">Explore published campus career fairs, workshops, and industry interactions.</p>
        </div>
        <button type="button" onClick={loadEvents} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
          <FiRefreshCw /> Refresh
        </button>
      </div>

      {events.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-slate-500">
          No published career events available right now.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {events.map((ev) => (
            <div key={ev._id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-slate-900 text-sm">{ev.title}</span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">{ev.category}</span>
              </div>
              <div className="text-slate-600">{ev.description}</div>
              <div className="text-slate-500">
                Date: {new Date(ev.event_date).toLocaleDateString()} · {ev.start_time}–{ev.end_time} · Venue: {ev.venue || "Online"}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button type="button" onClick={() => handleRegister(ev._id)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold">
                  <FiCheckCircle /> Register
                </button>
                <button type="button" onClick={() => handleCancel(ev._id)} className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
                  Cancel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default StudentCareerEvents;
