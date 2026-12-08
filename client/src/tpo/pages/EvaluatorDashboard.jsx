import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { FiCheck, FiX, FiClipboard } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import CodingProblemLibraryManager from "../components/CodingProblemLibraryManager";
import TrainingProgramManager from "../../components/training/TrainingProgramManager";

const EvaluatorDashboard = () => {
  const [assignments, setAssignments] = useState([]);
  const [mockAssignments, setMockAssignments] = useState([]);
  const [assignmentQueue, setAssignmentQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");

  const loadAssignments = async () => {
    setLoading(true);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const [evalRes, mockRes, assignRes] = await Promise.allSettled([
        customFetch.get(`/evaluator-assignments/my-assignments${qs}`),
        customFetch.get("/mock-campaigns/evaluator/assignments"),
        customFetch.get("/assignments/evaluator/queue"),
      ]);
      if (evalRes.status === "fulfilled") {
        setAssignments(evalRes.value.data.assignments || []);
      }
      if (mockRes.status === "fulfilled") {
        setMockAssignments(mockRes.value.data.assignments || []);
      }
      if (assignRes.status === "fulfilled") {
        setAssignmentQueue(assignRes.value.data.assignments || []);
      }
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load evaluator assignments");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssignments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const handleRespond = async (id, action) => {
    try {
      await customFetch.patch(`/evaluator-assignments/${id}/respond`, { action });
      toast.success(`Assignment ${action}ed`);
      await loadAssignments();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to respond to assignment");
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
          <FiClipboard className="text-[#3730a3]" /> My Evaluator Assignments
        </h1>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-xl bg-white"
        >
          <option value="">All Statuses</option>
          <option value="ASSIGNED">Assigned</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="COMPLETED">Completed</option>
          <option value="DECLINED">Declined</option>
        </select>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Loading assignments...</div>
      ) : assignments.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500 bg-white rounded-2xl border border-slate-200">
          No evaluator assignments found.
        </div>
      ) : (
        <div className="space-y-2">
          {assignments.map((a) => (
            <div key={a._id} className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between text-xs">
              <div>
                <p className="font-extrabold text-slate-800">
                  {a.exam_id?.title || "Evaluation Round"} · {a.student_id?.student_name || a.target_key}
                </p>
                <p className="text-slate-500 mt-0.5">
                  Scope: {a.assignment_scope} · Status: <span className="font-bold">{a.assignment_status}</span>
                </p>
              </div>
              {a.assignment_status === "ACCEPTED" && a.target_id && (
                <Link
                  to={`/dashboard/interviews/${a.target_id}/evaluate?examId=${a.exam_id?._id || a.exam_id || ""}`}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
                >
                  Evaluate Session
                </Link>
              )}
              {a.assignment_status === "ASSIGNED" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleRespond(a._id, "accept")}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                  >
                    <FiCheck /> Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(a._id, "decline")}
                    className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold inline-flex items-center gap-1"
                  >
                    <FiX /> Decline
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {mockAssignments.length > 0 && (
        <div className="pt-4 border-t border-slate-200 space-y-2">
          <h2 className="text-sm font-bold text-slate-800">Assigned Mock Campaign Interviews</h2>
          {mockAssignments.map((ma) => (
            <div
              key={ma._id}
              className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between text-xs"
            >
              <div>
                <p className="font-bold text-slate-800">
                  Campaign #{String(ma.campaign_id).slice(-6)} · Mode: {ma.interview_mode}
                </p>
                <p className="text-slate-500">Status: {ma.status}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {assignmentQueue.length > 0 && (
        <div className="pt-4 border-t border-slate-200 space-y-2">
          <h2 className="text-sm font-bold text-slate-800">Assigned Student Assignments to Evaluate</h2>
          {assignmentQueue.map((aq) => (
            <div
              key={aq._id}
              className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between text-xs"
            >
              <div>
                <p className="font-bold text-slate-800">{aq.title} ({aq.assignment_code})</p>
                <p className="text-slate-500">Type: {aq.assignment_type} · Marks: {aq.total_marks}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <CodingProblemLibraryManager userRole="Faculty" />
      <TrainingProgramManager userRole="Faculty" />
    </div>
  );
};

export default EvaluatorDashboard;
