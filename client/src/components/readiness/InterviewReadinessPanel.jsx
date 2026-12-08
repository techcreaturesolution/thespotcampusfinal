import React, { useEffect, useState } from "react";
import { FiMessageSquare, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const InterviewReadinessPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [interview, setInterview] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        if (isStudent) {
          const { data } = await customFetch.get("/readiness/interview/my");
          setInterview(data?.interview || null);
        } else if (studentId) {
          const { data } = await customFetch.get(`/readiness/interview/students/${studentId}`);
          setInterview(data?.interview || null);
        }
      } catch {
        // Non-blocking
      }
    };
    load();
  }, [isStudent, studentId]);

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <FiMessageSquare className="text-indigo-600" /> Interview Readiness
        </h4>
        {interview && (
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">
            {interview.overall_interview_score !== null ? `${interview.overall_interview_score} / 100` : interview.readiness_status} · Coverage {interview.evidence_coverage_percentage}%
          </span>
        )}
      </div>

      {interview ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {(interview.subcomponent_breakdown || []).map((sc) => (
              <div key={sc.key} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                <div className="text-slate-500">{sc.name} ({sc.weight}%)</div>
                <div className="font-bold text-slate-800">{sc.missing_data ? "Pending" : `${sc.score}%`}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span>Status: <b>{interview.readiness_status}</b></span>
            <span>Evaluated Sessions: <b>{interview.evaluated_sessions_count || 0}</b></span>
            <span className="inline-flex items-center gap-1">
              <FiTrendingUp /> Trend: <b>{interview.consistency?.trend || "INSUFFICIENT_HISTORY"}</b>
            </span>
          </div>
        </div>
      ) : (
        <p className="text-slate-500">
          Evaluates technical interview, HR interview, communication feedback, consistency, and mock interview readiness from finalized evaluations.
        </p>
      )}
    </div>
  );
};

export default InterviewReadinessPanel;
