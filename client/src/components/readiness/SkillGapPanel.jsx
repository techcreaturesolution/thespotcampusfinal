import React, { useEffect, useState } from "react";
import { FiAlertTriangle, FiTarget } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const SkillGapPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [targets, setTargets] = useState([]);
  const [selectedCode, setSelectedCode] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [analytics, setAnalytics] = useState(null);

  const loadData = async (code = selectedCode) => {
    try {
      const tRes = await customFetch.get("/readiness/skill-gap/targets").catch(() => ({ data: { profiles: [] } }));
      const profiles = tRes.data?.profiles || [];
      setTargets(profiles);
      const activeCode = code || profiles[0]?.code || "FULL_STACK_DEV";
      if (!code && activeCode) setSelectedCode(activeCode);

      if (isStudent) {
        const { data } = await customFetch.get(`/readiness/skill-gap/my?target_profile_code=${encodeURIComponent(activeCode)}`);
        setAnalysis(data || null);
      } else {
        const anRes = await customFetch.get("/readiness/skill-gap/analytics").catch(() => ({ data: null }));
        setAnalytics(anRes.data?.analytics || null);
        if (studentId) {
          const { data } = await customFetch.get(`/readiness/skill-gap/students/${studentId}?target_profile_code=${encodeURIComponent(activeCode)}`);
          setAnalysis(data || null);
        }
      }
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStudent, studentId, selectedCode]);

  const snap = analysis?.snapshot || null;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <FiTarget className="text-indigo-600" /> Skill Gap Analysis
        </h4>
        <div className="flex items-center gap-2">
          {targets.length > 0 && (
            <select
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
            >
              {targets.map((t) => (
                <option key={t.code} value={t.code}>{t.name}</option>
              ))}
            </select>
          )}
          {snap && (
            <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold">
              Match: {snap.readiness_match_percentage ?? 0}% · Critical Gaps: {snap.critical_gaps_count ?? 0}
            </span>
          )}
        </div>
      </div>

      {!isStudent && analytics && (
        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap gap-4">
          <span>Students Analyzed: <b>{analytics.students_analyzed}</b></span>
          <span>Critical Gap Students: <b>{analytics.students_with_critical_gaps}</b></span>
          {(analytics.common_deficiencies || []).length > 0 && (
            <span>
              Top Deficiency: <b>{analytics.common_deficiencies[0].skill_name}</b> ({analytics.common_deficiencies[0].student_count})
            </span>
          )}
        </div>
      )}

      {snap && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {(snap.skill_gaps || []).map((g) => (
              <div key={g.skill_code} className="p-2.5 rounded-lg border border-slate-200 bg-white space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">{g.skill_name}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${g.classification === "NO_GAP" ? "bg-emerald-100 text-emerald-700" : g.classification === "CRITICAL_GAP" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>
                    {g.classification.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="text-slate-500">
                  Current: <b>L{g.current_level} ({g.current_level_label})</b> vs Required: <b>L{g.required_level} ({g.required_level_label})</b>
                </div>
                <div className="text-[11px] text-slate-400">{g.reason}</div>
              </div>
            ))}
          </div>

          {(snap.recommendations || []).length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1">
              <div className="font-bold text-amber-900 flex items-center gap-1">
                <FiAlertTriangle /> Recommended Improvement Activities
              </div>
              {snap.recommendations.map((rec, i) => (
                <div key={i} className="text-amber-800">
                  • [{rec.priority}] {rec.resource_type}: <b>{rec.title}</b> ({rec.skill_code})
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SkillGapPanel;
