import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiUsers, FiCalendar, FiMapPin, FiCheckCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const StudentGdRound = () => {
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const applicationId = searchParams.get("applicationId");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const qs = applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : "";
        const res = await customFetch.get(`/gd/${examId}/student/overview${qs}`);
        setData(res.data);
      } catch (error) {
        toast.error(error.response?.data?.msg || "Failed to load GD round details");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [examId, applicationId]);

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading GD round...</div>;
  if (!data?.gd_round) return <div className="p-8 text-center text-sm text-rose-600">GD round unavailable.</div>;

  const { gd_round, group, my_status } = data;

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded bg-indigo-50 text-indigo-700">
          {gd_round.lifecycle_status}
        </span>
        <h1 className="text-xl font-extrabold text-slate-800">{gd_round.title}</h1>
        <p className="text-xs text-slate-600">{gd_round.instructions}</p>
        <p className="text-xs font-semibold text-slate-500">
          Prep: {gd_round.prep_time_minutes} mins · Discussion: {gd_round.discussion_duration_minutes} mins
        </p>
      </div>

      {group ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 text-xs">
          <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
            <FiUsers className="text-[#3730a3]" /> {group.group_name} (Group #{group.group_number})
          </h3>
          {group.scheduled_at && (
            <p className="text-slate-600 flex items-center gap-1.5">
              <FiCalendar /> {new Date(group.scheduled_at).toLocaleString()}
            </p>
          )}
          {(group.venue || group.meeting_link) && (
            <p className="text-slate-600 flex items-center gap-1.5">
              <FiMapPin /> {group.venue || group.meeting_link}
            </p>
          )}
          {group.topic ? (
            <div className="mt-2 p-3 rounded-xl bg-indigo-50/50 border border-indigo-100">
              <p className="font-bold text-indigo-900">Topic: {group.topic.title}</p>
              {group.topic.description && <p className="text-indigo-800 mt-1">{group.topic.description}</p>}
            </div>
          ) : (
            <p className="text-slate-400 italic">Topic will be revealed when the session begins.</p>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 text-xs text-slate-500">
          Group assignment pending.
        </div>
      )}

      {my_status?.result && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-xs text-emerald-900 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <FiCheckCircle className="w-5 h-5 text-emerald-600" />
            <span>Result: {my_status.result.passed ? "PASSED" : "FAILED"}</span>
          </div>
          <span className="font-extrabold">
            {my_status.result.final_score} ({my_status.result.percentage}%)
          </span>
        </div>
      )}
    </div>
  );
};

export default StudentGdRound;
