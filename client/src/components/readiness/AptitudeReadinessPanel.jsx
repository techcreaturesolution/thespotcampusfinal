import React, { useEffect, useState } from "react";
import { FiBarChart2, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const AptitudeReadinessPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [aptitude, setAptitude] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        if (isStudent) {
          const { data } = await customFetch.get("/readiness/aptitude/my");
          setAptitude(data?.aptitude || null);
        } else if (studentId) {
          const { data } = await customFetch.get(`/readiness/aptitude/students/${studentId}`);
          setAptitude(data?.aptitude || null);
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
          <FiBarChart2 className="text-indigo-600" /> Aptitude Performance Readiness
        </h4>
        {aptitude && (
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">
            {aptitude.overall_aptitude_score !== null ? `${aptitude.overall_aptitude_score} / 100` : "Insufficient Data"} · Coverage {aptitude.evidence_coverage_percentage}%
          </span>
        )}
      </div>

      {aptitude ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {(aptitude.category_breakdown || []).map((cat) => (
              <div key={cat.key} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                <div className="text-slate-500">{cat.name} ({cat.weight}%)</div>
                <div className="font-bold text-slate-800">{cat.missing_data ? "Pending" : `${cat.score}%`}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span>Accuracy: <b>{aptitude.accuracy_percentage ?? "N/A"}%</b></span>
            <span className="inline-flex items-center gap-1">
              <FiTrendingUp /> Trend: <b>{aptitude.trend?.trend || "INSUFFICIENT_HISTORY"}</b>
            </span>
            <span>Attempts: <b>{aptitude.attempt_count || 0}</b></span>
          </div>

          {(aptitude.topic_performance || []).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {aptitude.topic_performance.slice(0, 8).map((tp) => (
                <span key={tp.topic} className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  {tp.topic}: {tp.accuracy_percentage}%
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-slate-500">
          Evaluates quantitative aptitude, logical reasoning, verbal ability, topic accuracy, and difficulty-weighted performance from evaluated exams and mock tests.
        </p>
      )}
    </div>
  );
};

export default AptitudeReadinessPanel;
