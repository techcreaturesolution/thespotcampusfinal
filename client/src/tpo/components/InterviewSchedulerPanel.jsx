import React, { useState } from "react";
import { toast } from "react-toastify";
import { FiCalendar, FiClock, FiPlus } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { validateScheduleForm } from "../../utils/interviewScheduling";

const InterviewSchedulerPanel = ({ examId, onScheduled }) => {
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [form, setForm] = useState({
    student_id: "",
    scheduled_at: "",
    duration_minutes: 30,
    interview_format: "online",
    venue: "",
    meeting_link: "",
    interviewer_id: "",
  });

  const handleGenerateSlots = async () => {
    if (!date) {
      toast.error("Select a date to generate slots");
      return;
    }
    try {
      const { data } = await customFetch.post("/interview-scheduling/slots", {
        date,
        duration_minutes: form.duration_minutes,
        buffer_minutes: 10,
      });
      setSlots(data.slots || []);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to generate slots");
    }
  };

  const handleSchedule = async (e) => {
    e.preventDefault();
    const check = validateScheduleForm(form);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    try {
      await customFetch.post(`/interview-scheduling/round/${examId}/schedule`, {
        ...form,
        interviewers: form.interviewer_id ? [{ user_id: form.interviewer_id, is_primary: true }] : [],
      });
      toast.success("Interview scheduled");
      if (onScheduled) onScheduled();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to schedule interview");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
        <FiCalendar className="text-[#3730a3]" /> Schedule Interview Slot
      </h3>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-200 rounded-xl"
        />
        <button type="button" onClick={handleGenerateSlots} className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1">
          <FiClock /> Generate Available Slots
        </button>
      </div>

      {slots.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {slots.map((s) => (
            <button
              key={s.start_at}
              type="button"
              onClick={() => setForm((p) => ({ ...p, scheduled_at: s.start_at }))}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                form.scheduled_at === s.start_at ? "bg-[#3730a3] text-white border-[#3730a3]" : "bg-slate-50 border-slate-200 text-slate-700"
              }`}
            >
              {new Date(s.start_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={handleSchedule} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <input
          type="text"
          required
          placeholder="Candidate Student ID"
          value={form.student_id}
          onChange={(e) => setForm((p) => ({ ...p, student_id: e.target.value }))}
          className="px-3 py-2 border border-slate-200 rounded-xl"
        />
        <input
          type="text"
          placeholder="Interviewer User ID"
          value={form.interviewer_id}
          onChange={(e) => setForm((p) => ({ ...p, interviewer_id: e.target.value }))}
          className="px-3 py-2 border border-slate-200 rounded-xl"
        />
        <select
          value={form.interview_format}
          onChange={(e) => setForm((p) => ({ ...p, interview_format: e.target.value }))}
          className="px-3 py-2 border border-slate-200 rounded-xl"
        >
          <option value="online">Online</option>
          <option value="offline">Offline</option>
          <option value="hybrid">Hybrid</option>
        </select>
        <input
          type="text"
          placeholder={form.interview_format === "online" ? "Meeting Link" : "Venue / Room"}
          value={form.interview_format === "online" ? form.meeting_link : form.venue}
          onChange={(e) =>
            setForm((p) =>
              p.interview_format === "online" ? { ...p, meeting_link: e.target.value } : { ...p, venue: e.target.value },
            )
          }
          className="px-3 py-2 border border-slate-200 rounded-xl"
        />
        <button type="submit" className="sm:col-span-2 px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold inline-flex items-center justify-center gap-1">
          <FiPlus /> Confirm Schedule
        </button>
      </form>
    </div>
  );
};

export default InterviewSchedulerPanel;
