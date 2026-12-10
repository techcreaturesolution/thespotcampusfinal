import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiUserCheck, FiUsers, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { ASSIGNMENT_STRATEGY_OPTIONS, validateManualAssignmentForm } from "../../utils/evaluatorAssignment";

const EvaluatorAssignmentManager = ({ examId }) => {
  const [dashboard, setDashboard] = useState(null);
  const [evaluatorId, setEvaluatorId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [strategy, setStrategy] = useState("ROUND_ROBIN");

  const loadDashboard = async () => {
    if (!examId) return;
    try {
      const { data } = await customFetch.get(`/evaluator-assignments/round/${examId}/dashboard`);
      setDashboard(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load evaluator assignments");
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  const handleAssign = async (e) => {
    e.preventDefault();
    const check = validateManualAssignmentForm({ evaluator_id: evaluatorId });
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    try {
      await customFetch.post(`/evaluator-assignments/round/${examId}/assign`, {
        evaluator_id: evaluatorId,
        student_id: studentId || undefined,
      });
      toast.success("Evaluator assigned");
      setEvaluatorId("");
      setStudentId("");
      await loadDashboard();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to assign evaluator");
    }
  };

  const handleAutoAssign = async () => {
    if (!evaluatorId.trim() || !dashboard?.unassigned_candidates?.length) {
      toast.error("Enter comma-separated evaluator IDs and ensure unassigned candidates exist");
      return;
    }
    try {
      const evaluator_ids = evaluatorId.split(",").map((s) => s.trim()).filter(Boolean);
      await customFetch.post(`/evaluator-assignments/round/${examId}/auto-assign`, {
        evaluator_ids,
        targets: dashboard.unassigned_candidates,
        strategy,
      });
      toast.success("Auto-assignment completed");
      await loadDashboard();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Auto-assignment failed");
    }
  };

  const assignments = dashboard?.assignments || [];
  const workload = dashboard?.workload || [];
  const unassigned = dashboard?.unassigned_candidates || [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Total Assignments</p>
          <p className="text-lg font-extrabold text-slate-800">{assignments.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Unassigned Candidates</p>
          <p className="text-lg font-extrabold text-amber-700">{unassigned.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Active Evaluators</p>
          <p className="text-lg font-extrabold text-slate-800">{workload.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-bold text-slate-500 uppercase">Declined</p>
          <p className="text-lg font-extrabold text-rose-700">
            {assignments.filter((a) => a.assignment_status === "DECLINED").length}
          </p>
        </div>
      </div>

      <form onSubmit={handleAssign} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <h4 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
          <FiUserCheck className="text-[#3730a3]" /> Assign / Auto-Assign Evaluators
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            placeholder="Evaluator ID (or comma-separated for Auto)"
            value={evaluatorId}
            onChange={(e) => setEvaluatorId(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Student ID (optional for stage-level)"
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
          />
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
          >
            {ASSIGNMENT_STRATEGY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
            Assign Evaluator
          </button>
          <button type="button" onClick={handleAutoAssign} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold inline-flex items-center gap-1">
            <FiRefreshCw className="w-3.5 h-3.5" /> Auto-Assign Unassigned ({unassigned.length})
          </button>
        </div>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <h4 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5 mb-2">
          <FiUsers className="text-[#3730a3]" /> Evaluator Workload
        </h4>
        {workload.length === 0 ? (
          <p className="text-xs text-slate-500">No evaluator workload recorded yet.</p>
        ) : (
          <div className="space-y-1.5 text-xs">
            {workload.map((w) => (
              <div key={w.evaluator_id} className="p-2 rounded-xl bg-slate-50 flex items-center justify-between">
                <span className="font-bold text-slate-800">{w.name}</span>
                <span className="text-slate-600">
                  Assigned: {w.assigned} · Pending: {w.pending} · Completed: {w.completed}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default EvaluatorAssignmentManager;
