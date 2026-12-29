import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiAward, FiRefreshCw, FiSliders } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";
import ScoreComponentManager from "./ScoreComponentManager";
import AcademicReadinessPanel from "./AcademicReadinessPanel";
import TechnicalReadinessPanel from "./TechnicalReadinessPanel";
import AptitudeReadinessPanel from "./AptitudeReadinessPanel";
import CodingReadinessPanel from "./CodingReadinessPanel";
import InterviewReadinessPanel from "./InterviewReadinessPanel";
import SkillGapPanel from "./SkillGapPanel";
import RecommendationsPanel from "./RecommendationsPanel";
import ScoreHistoryPanel from "./ScoreHistoryPanel";

const ReadinessScoreManager = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [overview, setOverview] = useState(null);
  const [config, setConfig] = useState(null);
  const [levelFilter, setLevelFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [showConfig, setShowConfig] = useState(false);
  const [showComponents, setShowComponents] = useState(false);
  const [calcStatus, setCalcStatus] = useState(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (levelFilter) qs.set("readiness_level", levelFilter);
      const [ovRes, cfgRes, stRes] = await Promise.all([
        customFetch.get(`/readiness/overview?${qs.toString()}`).catch(() => ({ data: null })),
        customFetch.get("/readiness/config").catch(() => ({ data: { config: null } })),
        customFetch.get("/readiness/calculation-status").catch(() => ({ data: null })),
      ]);
      setOverview(ovRes.data || null);
      setConfig(cfgRes.data?.config || null);
      setCalcStatus(stRes.data || null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelFilter]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    if (!config) return;
    try {
      await customFetch.put("/readiness/config", {
        categories: config.categories,
        levels: config.levels,
        min_overall_evidence_categories: config.min_overall_evidence_categories,
      });
      toast.success("Readiness scoring configuration updated");
      setShowConfig(false);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update readiness configuration");
    }
  };

  const handleBulkRecalculate = async () => {
    try {
      const { data } = await customFetch.post("/readiness/recalculate", {});
      toast.success(`Recalculated ${data.succeeded}/${data.total} students`);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Bulk recalculation failed");
    }
  };

  const summary = overview?.summary;
  const students = overview?.students || [];
  const totalWeight = (config?.categories || [])
    .filter((c) => c.enabled !== false)
    .reduce((s, c) => s + Number(c.weight || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiAward className="text-indigo-600" /> Career Readiness Score ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Configurable weighted employability scoring across aptitude, technical, coding, communication, training, interview, and academic evidence.
          </p>
        </div>
        {isCoordinator && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowComponents((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
            >
              {showComponents ? "Hide Components" : "Score Components"}
            </button>
            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
            >
              <FiSliders /> {showConfig ? "Close Weights" : "Configure Weights"}
            </button>
            <button
              type="button"
              onClick={handleBulkRecalculate}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
            >
              <FiRefreshCw /> Recalculate All
            </button>
          </div>
        )}
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Students / Calculated</div>
            <div className="text-xl font-bold">{summary.total_students} / {summary.calculated_count}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Highly Ready / Ready</div>
            <div className="text-xl font-bold text-emerald-800">
              {summary.highly_ready_count} / {summary.ready_count}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Developing / Needs Imp.</div>
            <div className="text-xl font-bold text-amber-800">
              {summary.developing_count} / {summary.needs_improvement_count}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-rose-700">Insufficient Data</div>
            <div className="text-xl font-bold text-rose-800">{summary.insufficient_data_count}</div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">Average Score</div>
            <div className="text-xl font-bold text-indigo-800">{summary.average_readiness_score ?? "—"}</div>
          </div>
        </div>
      )}

      {showConfig && config && isCoordinator && (
        <form onSubmit={handleSaveConfig} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center justify-between font-bold text-slate-900">
            <span>Category Weights (Config v{config.config_version})</span>
            <span className={totalWeight === 100 ? "text-emerald-700" : "text-rose-600"}>
              Active Sum: {totalWeight}% (must equal 100%)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            {(config.categories || []).map((cat, idx) => (
              <div key={cat.key} className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-900">{cat.name}</div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={cat.weight}
                    onChange={(e) => {
                      const next = [...config.categories];
                      next[idx] = { ...next[idx], weight: Number(e.target.value) };
                      setConfig((c) => ({ ...c, categories: next }));
                    }}
                    className="w-16 px-2 py-1 rounded border border-slate-200"
                  />
                  <span>%</span>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-1.5 rounded bg-emerald-600 text-white font-bold">
              Save Configuration
            </button>
          </div>
        </form>
      )}

      {showComponents && (
        <div className="p-4 rounded-2xl border border-slate-200 bg-white">
          <ScoreComponentManager userRole={userRole} />
        </div>
      )}

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <AcademicReadinessPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <TechnicalReadinessPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <AptitudeReadinessPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <CodingReadinessPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <InterviewReadinessPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <SkillGapPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <RecommendationsPanel userRole={userRole} />
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white">
        <ScoreHistoryPanel userRole={userRole} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {calcStatus?.queue_counts && (
          <div className="text-slate-500">
            Recalculation Queue — Pending: <b>{calcStatus.queue_counts.PENDING}</b> · Completed: <b>{calcStatus.queue_counts.COMPLETED}</b> · Failed: <b>{calcStatus.queue_counts.FAILED}</b>
          </div>
        )}
        <select
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">All Readiness Levels</option>
          <option value="Highly Ready">Highly Ready</option>
          <option value="Ready">Ready</option>
          <option value="Developing">Developing</option>
          <option value="Needs Improvement">Needs Improvement</option>
          <option value="Insufficient Data">Insufficient Data</option>
        </select>
      </div>

      {loading ? (
        <div className="text-xs text-slate-500">Loading readiness scores...</div>
      ) : students.length === 0 ? (
        <div className="text-xs text-slate-500">No readiness score snapshots found yet. Click Recalculate All to compute scores.</div>
      ) : (
        <div className="space-y-2 text-xs">
          {students.map((st) => (
            <div key={st._id || st.student_id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">
                  {st.student_id?.student_name || st.student_id}
                </div>
                <div className="text-slate-500">
                  Score: <b>{st.overall_score ?? "—"}</b> · Level: <b>{st.readiness_level}</b> · Coverage: {st.evidence_coverage_percentage}% · Config v{st.config_version}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                {st.calculation_status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ReadinessScoreManager;
