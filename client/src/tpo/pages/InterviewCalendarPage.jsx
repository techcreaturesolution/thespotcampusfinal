import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiCalendar } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import InterviewSchedulerPanel from "../components/InterviewSchedulerPanel";

const InterviewCalendarPage = () => {
  const { examId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadCalendar = async () => {
    setLoading(true);
    try {
      const res = await customFetch.get(`/interview-scheduling/round/${examId}/calendar`);
      setData(res.data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load interview calendar");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (examId) loadCalendar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading interview calendar...</div>;

  const metrics = data?.metrics || {};
  const events = data?.calendar_events || [];

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-5">
      <h1 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
        <FiCalendar className="text-[#3730a3]" /> {data?.exam?.title || "Interview"} — Schedule & Calendar
      </h1>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Total", value: metrics.totalInterviews ?? 0 },
          { label: "Confirmed", value: metrics.confirmed ?? 0 },
          { label: "Rescheduled", value: metrics.rescheduled ?? 0 },
          { label: "Cancelled", value: metrics.cancelled ?? 0 },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-[11px] font-bold text-slate-500 uppercase">{item.label}</p>
            <p className="text-lg font-extrabold text-slate-800">{item.value}</p>
          </div>
        ))}
      </div>

      <InterviewSchedulerPanel examId={examId} onScheduled={loadCalendar} />

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
        <h3 className="text-sm font-extrabold text-slate-800">Scheduled Calendar Events ({events.length})</h3>
        {events.length === 0 ? (
          <p className="text-xs text-slate-500">No interview events scheduled yet.</p>
        ) : (
          events.map((ev) => (
            <div key={ev.session_id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
              <div>
                <p className="font-bold text-slate-800">{ev.title}</p>
                <p className="text-slate-500">{new Date(ev.start_at).toLocaleString()} · {ev.interview_format}</p>
              </div>
              <span className="font-bold uppercase text-[10px] px-2 py-1 rounded bg-white border border-slate-200">
                {ev.status}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default InterviewCalendarPage;
