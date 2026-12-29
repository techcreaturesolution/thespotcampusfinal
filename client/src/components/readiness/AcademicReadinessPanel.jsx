import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiBookOpen, FiSliders, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const AcademicReadinessPanel = ({ userRole = "College", studentId = null }) => {
  const canManage = hasAllowedRole(userRole, ["Admin", "College", "TPO", "Academic & Training Coordinator"]);
  const isStudent = userRole === "Student";
  const [rule, setRule] = useState(null);
  const [academic, setAcademic] = useState(null);
  const [showRuleForm, setShowRuleForm] = useState(false);

  const loadData = async () => {
    try {
      if (isStudent) {
        const { data } = await customFetch.get("/readiness/academic/my");
        setAcademic(data?.academic || null);
      } else {
        const ruleRes = await customFetch.get("/readiness/academic/grading-rule").catch(() => ({ data: null }));
        setRule(ruleRes.data?.rule || null);
        if (studentId) {
          const stuRes = await customFetch.get(`/readiness/academic/students/${studentId}`).catch(() => ({ data: null }));
          setAcademic(stuRes.data?.academic || null);
        }
      }
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, userRole]);

  const handleSaveRule = async (e) => {
    e.preventDefault();
    if (!rule) return;
    try {
      const { data } = await customFetch.put("/readiness/academic/grading-rule", rule);
      setRule(data.rule);
      setShowRuleForm(false);
      toast.success("Academic grading scale & backlog rules updated");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update grading rule");
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <FiBookOpen className="text-indigo-600" /> Academic Performance Readiness
        </h4>
        {canManage && rule && (
          <button
            type="button"
            onClick={() => setShowRuleForm((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold"
          >
            <FiSliders /> {showRuleForm ? "Close Scale Rules" : `Grading Scale: ${rule.scale_type} (/${rule.max_scale})`}
          </button>
        )}
      </div>

      {showRuleForm && canManage && rule && (
        <form onSubmit={handleSaveRule} className="p-3 rounded-xl border border-slate-200 bg-slate-50 grid grid-cols-2 md:grid-cols-4 gap-2">
          <select
            value={rule.scale_type}
            onChange={(e) => {
              const st = e.target.value;
              const max = st === "GPA_4" ? 4 : st === "PERCENTAGE" ? 100 : 10;
              setRule((r) => ({ ...r, scale_type: st, max_scale: max, multiplier: 100 / max }));
            }}
            className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
          >
            <option value="CGPA_10">10-Point CGPA</option>
            <option value="GPA_4">4-Point GPA</option>
            <option value="PERCENTAGE">Percentage (100)</option>
            <option value="CUSTOM">Custom Scale</option>
          </select>
          <select
            value={rule.conversion_formula}
            onChange={(e) => setRule((r) => ({ ...r, conversion_formula: e.target.value }))}
            className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
          >
            <option value="LINEAR">Linear ((CGPA / Max) × 100)</option>
            <option value="MULTIPLIER_MINUS_OFFSET">Multiplier − Offset</option>
            <option value="DIRECT_PERCENTAGE">Direct Percentage</option>
          </select>
          <input
            type="number"
            step="0.1"
            value={rule.backlog_penalty_per_active}
            onChange={(e) => setRule((r) => ({ ...r, backlog_penalty_per_active: Number(e.target.value) }))}
            placeholder="Active Backlog Penalty"
            className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
          />
          <button type="submit" className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">
            Save Grading Rule
          </button>
        </form>
      )}

      {academic && (
        <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-slate-500">Academic Readiness Score: </span>
              <span className="font-black text-indigo-700 text-sm">
                {academic.overall_academic_score ?? "Insufficient Data"}
              </span>
            </div>
            <div className="flex items-center gap-3 text-slate-600">
              <span>Coverage: <b>{academic.evidence_coverage_percentage}%</b></span>
              <span className="inline-flex items-center gap-1">
                <FiTrendingUp /> Trend: <b>{academic.consistency?.trend || "INSUFFICIENT_HISTORY"}</b>
              </span>
              <span>Active Backlogs: <b>{academic.backlog_summary?.active_backlogs ?? 0}</b></span>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {(academic.subcomponent_breakdown || []).map((sc) => (
              <div key={sc.key} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                <div className="text-slate-500">{sc.name} ({sc.weight}%)</div>
                <div className="font-bold text-slate-800">{sc.missing_data ? "Pending" : `${sc.score}%`}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AcademicReadinessPanel;
