import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiCalendar, FiVideo, FiMapPin, FiCheckCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const StudentTechnicalInterview = () => {
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const applicationId = searchParams.get("applicationId");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const qs = applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : "";
        const res = await customFetch.get(`/technical-interviews/${examId}/student/overview${qs}`);
        setData(res.data);
      } catch (error) {
        toast.error(error.response?.data?.msg || "Failed to load technical interview");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [examId, applicationId]);

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading interview details...</div>;
  if (!data?.round) return <div className="p-8 text-center text-sm text-rose-600">Interview unavailable.</div>;

  const { round, session } = data;

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-2">
        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded bg-indigo-50 text-indigo-700">
          {round.lifecycle_status}
        </span>
        <h1 className="text-xl font-extrabold text-slate-800">{round.title}</h1>
        <p className="text-xs text-slate-600">{round.instructions}</p>
      </div>

      {session ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 text-xs">
          <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
            <FiVideo className="text-[#3730a3]" /> Interview Schedule ({session.interview_format?.toUpperCase()})
          </h3>
          <p className="text-slate-600 flex items-center gap-1.5">
            <FiCalendar /> {new Date(session.scheduled_at).toLocaleString()} ({session.duration_minutes} mins)
          </p>
          {(session.venue || session.meeting_link) && (
            <p className="text-slate-600 flex items-center gap-1.5">
              <FiMapPin /> {session.meeting_link || session.venue}
            </p>
          )}
          <p className="font-semibold text-slate-700">Status: {session.session_lifecycle}</p>
          {session.result && (
            <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center justify-between">
              <span className="font-bold flex items-center gap-1.5"><FiCheckCircle /> {session.result.passed ? "PASSED" : "FAILED"}</span>
              <span className="font-extrabold">{session.result.final_score}/{session.result.max_score} ({session.result.percentage}%)</span>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 text-xs text-slate-500">
          Your technical interview slot is not scheduled yet.
        </div>
      )}
    </div>
  );
};

export default StudentTechnicalInterview;
