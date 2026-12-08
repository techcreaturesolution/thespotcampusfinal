import React, { useEffect, useState } from "react";
import { FiCode, FiCpu } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const TechnicalReadinessPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [technical, setTechnical] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        if (isStudent) {
          const { data } = await customFetch.get("/readiness/technical/my");
          setTechnical(data?.technical || null);
        } else if (studentId) {
          const { data } = await customFetch.get(`/readiness/technical/students/${studentId}`);
          setTechnical(data?.technical || null);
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
          <FiCpu className="text-indigo-600" /> Technical Skills Readiness
        </h4>
        {technical && (
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">
            {technical.overall_technical_score !== null ? `${technical.overall_technical_score} / 100` : "Insufficient Data"} · Coverage {technical.evidence_coverage_percentage}%
          </span>
        )}
      </div>

      {technical ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {(technical.subcomponent_breakdown || []).map((sc) => (
              <div key={sc.key} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                <div className="text-slate-500">{sc.name} ({sc.weight}%)</div>
                <div className="font-bold text-slate-800">{sc.missing_data ? "Pending" : `${sc.score}%`}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <span className="font-semibold text-slate-600 inline-flex items-center gap-1">
              <FiCode /> Verified Languages:
            </span>
            {(technical.language_proficiency || []).length === 0 ? (
              <span className="text-slate-400">No evaluated coding submissions yet</span>
            ) : (
              technical.language_proficiency.map((lp) => (
                <span key={lp.language} className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                  {lp.language.toUpperCase()}: {lp.verified_score}% ({lp.proficiency_level})
                </span>
              ))
            )}
          </div>

          {(technical.self_declared_skills || []).length > 0 && (
            <div className="flex flex-wrap gap-1.5 items-center text-slate-500">
              <span>Self-Declared Skills (Unverified):</span>
              {technical.self_declared_skills.map((sk, idx) => (
                <span key={idx} className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  {sk.skill_name} ({sk.proficiency})
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-slate-500">
          Evaluates verified coding submissions, technical assessments, practical assignments, and technical interview feedback.
        </p>
      )}
    </div>
  );
};

export default TechnicalReadinessPanel;
