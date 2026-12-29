import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheckCircle, FiDownload, FiTrendingUp, FiXCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const TrainingCompletionPanel = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [programs, setPrograms] = useState([]);
  const [selectedProgramId, setSelectedProgramId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);

  const [ruleForm, setRuleForm] = useState({
    calculation_method: "MODULE_BASED",
    min_attendance_percentage: 75,
    min_assessment_score_percentage: 40,
    require_manual_approval: false,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (selectedProgramId) qs.set("program_id", selectedProgramId);
      if (statusFilter) qs.set("completion_status", statusFilter);
      const [pRes, dRes] = await Promise.all([
        customFetch.get("/training/programs").catch(() => ({ data: { programs: [] } })),
        customFetch.get(`/training/progress/dashboard?${qs.toString()}`).catch(() => ({ data: null })),
      ]);
      const progs = pRes.data?.programs || [];
      setPrograms(progs);
      setDashboard(dRes.data || null);
      if (!selectedProgramId && progs[0]?._id) {
        setSelectedProgramId(progs[0]._id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProgramId, statusFilter]);

  const handleSaveRules = async (e) => {
    e.preventDefault();
    if (!selectedProgramId) return;
    try {
      await customFetch.put(`/training/completion-rules/${selectedProgramId}`, {
        ...ruleForm,
        min_attendance_percentage: Number(ruleForm.min_attendance_percentage),
        min_assessment_score_percentage: Number(ruleForm.min_assessment_score_percentage),
      });
      toast.success("Completion rules updated");
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update completion rules");
    }
  };

  const handleDecision = async (progressId, decision) => {
    try {
      let reason = "";
      if (decision === "REJECTED") {
        reason = window.prompt("Enter rejection reason:");
        if (!reason) return;
      }
      await customFetch.post(`/training/completion/${progressId}/decision`, { decision, reason });
      toast.success(`Completion ${decision.toLowerCase()}`);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Action failed");
    }
  };

  const handleExportCsv = () => {
    const rows = dashboard?.records || [];
    const header = "Student,Program,Batch,Progress %,Status,Eligibility\n";
    const body = rows
      .map(
        (r) =>
          `"${r.student_id?.student_name || r.student_id}","${r.program_id?.title || ""}","${r.batch_id?.batch_name || ""}",${r.overall_progress},${r.completion_status},${r.eligibility_status}`,
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "training_completion_report.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const summary = dashboard?.summary;
  const records = dashboard?.records || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiTrendingUp className="text-indigo-600" /> Training Completion Tracking ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Monitor module progress, attendance, assignments, assessments, at-risk students, and completion approvals.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          <FiDownload /> Export Report CSV
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total Students</div>
            <div className="text-xl font-bold">{summary.total_students}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Completed</div>
            <div className="text-xl font-bold text-emerald-800">{summary.completed}</div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">On Track / In Progress</div>
            <div className="text-xl font-bold text-indigo-800">{summary.on_track + summary.in_progress}</div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">At Risk / Delayed</div>
            <div className="text-xl font-bold text-amber-800">{summary.at_risk + summary.delayed}</div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
            <div className="text-purple-700">Pending Approval</div>
            <div className="text-xl font-bold text-purple-800">{summary.pending_approval}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Avg Progress</div>
            <div className="text-xl font-bold">{summary.average_progress}%</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <select
          value={selectedProgramId}
          onChange={(e) => setSelectedProgramId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">All Training Programs</option>
          {programs.map((p) => (
            <option key={p._id} value={p._id}>{p.title}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">All Completion Statuses</option>
          <option value="NOT_STARTED">Not Started</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="ON_TRACK">On Track</option>
          <option value="AT_RISK">At Risk</option>
          <option value="DELAYED">Delayed</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </div>

      {isCoordinator && selectedProgramId && (
        <form onSubmit={handleSaveRules} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-3 text-xs">
          <select
            value={ruleForm.calculation_method}
            onChange={(e) => setRuleForm((r) => ({ ...r, calculation_method: e.target.value }))}
            className="px-2 py-1 rounded border border-slate-200 bg-white"
          >
            <option value="MODULE_BASED">Module-Based Progress</option>
            <option value="WEIGHTED">Weighted Progress</option>
          </select>
          <label className="flex items-center gap-1">
            Min Attendance %:
            <input
              type="number"
              min={0}
              max={100}
              value={ruleForm.min_attendance_percentage}
              onChange={(e) => setRuleForm((r) => ({ ...r, min_attendance_percentage: e.target.value }))}
              className="w-16 px-2 py-1 rounded border border-slate-200 bg-white"
            />
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={ruleForm.require_manual_approval}
              onChange={(e) => setRuleForm((r) => ({ ...r, require_manual_approval: e.target.checked }))}
            />
            Manual Approval Required
          </label>
          <button type="submit" className="ml-auto px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold">
            Save Completion Rules
          </button>
        </form>
      )}

      {loading ? (
        <div className="text-xs text-slate-500">Loading completion progress...</div>
      ) : records.length === 0 ? (
        <div className="text-xs text-slate-500">No training progress records found.</div>
      ) : (
        <div className="space-y-2 text-xs">
          {records.map((r) => (
            <div key={r._id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">
                  {r.student_id?.student_name || r.student_id} — {r.program_id?.title} ({r.batch_id?.batch_name})
                </div>
                <div className="text-slate-500">
                  Progress: <b>{r.overall_progress}%</b> · Status: <b>{r.completion_status}</b> · Eligibility: <b>{r.eligibility_status}</b>
                  {r.metrics_snapshot?.missing_requirements?.length > 0 && (
                    <span className="text-rose-600"> · Pending: {r.metrics_snapshot.missing_requirements.join(", ")}</span>
                  )}
                </div>
              </div>
              {isCoordinator && r.completion_status === "PENDING_APPROVAL" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleDecision(r._id, "APPROVED")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                  >
                    <FiCheckCircle /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(r._id, "REJECTED")}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white font-semibold"
                  >
                    <FiXCircle /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TrainingCompletionPanel;
