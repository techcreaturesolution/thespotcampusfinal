import React, { useEffect, useState } from "react";
import { FiTerminal, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const CodingReadinessPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [coding, setCoding] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        if (isStudent) {
          const { data } = await customFetch.get("/readiness/coding/my");
          setCoding(data?.coding || null);
        } else if (studentId) {
          const { data } = await customFetch.get(`/readiness/coding/students/${studentId}`);
          setCoding(data?.coding || null);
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
          <FiTerminal className="text-indigo-600" /> Coding Performance Readiness
        </h4>
        {coding && (
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">
            {coding.overall_coding_score !== null ? `${coding.overall_coding_score} / 100` : "Insufficient Data"} · Coverage {coding.evidence_coverage_percentage}%
          </span>
        )}
      </div>

      {coding ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {(coding.subcomponent_breakdown || []).map((sc) => (
              <div key={sc.key} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                <div className="text-slate-500">{sc.name} ({sc.weight}%)</div>
                <div className="font-bold text-slate-800">{sc.missing_data ? "Pending" : `${sc.score}%`}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            <span>
              Solved: <b>{coding.problem_solving?.unique_problems_solved || 0}/{coding.problem_solving?.unique_problems_evaluated || 0}</b>
            </span>
            <span>Test Accuracy: <b>{coding.test_case_accuracy?.score ?? "N/A"}%</b></span>
            <span className="inline-flex items-center gap-1">
              <FiTrendingUp /> Trend: <b>{coding.trend?.trend || "INSUFFICIENT_HISTORY"}</b>
            </span>
          </div>
        </div>
      ) : (
        <p className="text-slate-500">
          Evaluates unique solved problems, test-case accuracy (including hidden cases), difficulty performance, execution compliance, and coding assessments.
        </p>
      )}
    </div>
  );
};

export default CodingReadinessPanel;
