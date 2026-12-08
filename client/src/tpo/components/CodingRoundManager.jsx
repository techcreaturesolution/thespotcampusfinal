import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCode, FiPlay, FiClock, FiAward, FiPlus } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { CODING_LANGUAGE_OPTIONS, validateCodingConfigForm } from "../../utils/codingRound";

const CodingRoundManager = ({ examId: initialExamId, placementDriveId, stageId, jobId, onConfigured }) => {
  const [examId, setExamId] = useState(initialExamId || "");
  const [dashboard, setDashboard] = useState(null);
  const [libraryProblems, setLibraryProblems] = useState([]);
  const [selectedLibIds, setSelectedLibIds] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [eligibleCandidates, setEligibleCandidates] = useState([]);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState([]);
  const [scheduleForm, setScheduleForm] = useState({ window_start_at: "", window_end_at: "" });
  const [candidateIdsInput, setCandidateIdsInput] = useState("");

  const [configForm, setConfigForm] = useState({
    title: "Placement Coding Assessment",
    instructions: "Solve the coding problems within the allotted time.",
    duration_minutes: 90,
    passing_percentage: 50,
    submission_limit_per_problem: 10,
    global_submission_limit: 40,
    max_attempts: 1,
    allowed_languages: ["python", "javascript", "cpp", "java"],
  });

  const [problemForm, setProblemForm] = useState({
    title: "",
    statement: "",
    difficulty: "medium",
    marks: 20,
    time_limit_ms: 2000,
    sample_input: "",
    sample_output: "",
  });

  const loadDashboard = async (idToLoad) => {
    if (!idToLoad) return;
    try {
      const [dashRes, candRes, eligRes, libRes] = await Promise.all([
        customFetch.get(`/coding/${idToLoad}/dashboard`),
        customFetch.get(`/coding/${idToLoad}/candidates`).catch(() => ({ data: { candidates: [] } })),
        customFetch.get(`/coding/${idToLoad}/eligible-candidates`).catch(() => ({ data: { eligible_candidates: [] } })),
        customFetch.get("/coding-problems?status=PUBLISHED&limit=50").catch(() => ({ data: { problems: [] } })),
      ]);
      setDashboard(dashRes.data);
      setCandidates(candRes.data?.candidates || []);
      setEligibleCandidates(eligRes.data?.eligible_candidates || []);
      setLibraryProblems(libRes.data?.problems || []);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load coding dashboard");
    }
  };

  const handleScheduleLifecycle = async () => {
    if (!examId || !scheduleForm.window_start_at || !scheduleForm.window_end_at) {
      toast.error("Please select both start and end times");
      return;
    }
    try {
      await customFetch.patch(`/coding/${examId}/lifecycle`, {
        action: "schedule",
        window_start_at: new Date(scheduleForm.window_start_at).toISOString(),
        window_end_at: new Date(scheduleForm.window_end_at).toISOString(),
      });
      toast.success("Coding round scheduled");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to schedule coding round");
    }
  };

  const handleAssignSelectedCandidates = async () => {
    if (!examId || selectedCandidateIds.length === 0) return;
    try {
      await customFetch.post(`/coding/${examId}/candidates/assign`, {
        student_ids: selectedCandidateIds,
      });
      toast.success(`Assigned ${selectedCandidateIds.length} eligible candidate(s)`);
      setSelectedCandidateIds([]);
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to assign selected candidates");
    }
  };

  const handleRemoveCandidate = async (studentId) => {
    if (!examId) return;
    try {
      await customFetch.delete(`/coding/${examId}/candidates/${studentId}`);
      toast.success("Candidate removed");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to remove candidate");
    }
  };

  const handleAssignLibraryProblems = async () => {
    if (!examId || selectedLibIds.length === 0) return;
    try {
      await customFetch.post(`/coding/${examId}/assign-library-problems`, {
        problem_ids: selectedLibIds,
      });
      toast.success("Library problems imported");
      setSelectedLibIds([]);
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to import library problems");
    }
  };

  const handleAssignCandidates = async () => {
    const ids = candidateIdsInput
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!examId || ids.length === 0) return;
    try {
      await customFetch.post(`/coding/${examId}/candidates/assign`, { student_ids: ids });
      toast.success("Candidates assigned to coding round");
      setCandidateIdsInput("");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to assign candidates");
    }
  };

  const handleOverrideCandidate = async (studentId, outcome) => {
    if (!examId) return;
    try {
      await customFetch.post(`/coding/${examId}/candidates/${studentId}/override`, {
        outcome,
        reason: `Reviewer set ${outcome} from CodingRoundManager`,
      });
      toast.success(`Candidate updated to ${outcome}`);
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to update candidate outcome");
    }
  };

  const handleRecalculateResults = async () => {
    if (!examId) return;
    try {
      const { data } = await customFetch.post(`/coding/${examId}/recalculate-results`);
      toast.success(`Recalculated ${data?.recalculated_attempts ?? 0} attempt(s)`);
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to recalculate results");
    }
  };

  const handleExportReport = async () => {
    if (!examId) return;
    try {
      const { data } = await customFetch.get(`/coding/${examId}/export?format=csv`);
      const blob = new Blob([data?.csv || ""], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `coding-round-${examId}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${data?.total_rows || 0} candidate rows`);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to export round report");
    }
  };

  useEffect(() => {
    if (examId) loadDashboard(examId);
  }, [examId]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const check = validateCodingConfigForm(configForm);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    try {
      const { data } = await customFetch.post("/coding", {
        ...configForm,
        placement_drive_id: placementDriveId || undefined,
        stage_id: stageId || undefined,
        job_id: jobId || undefined,
      });
      toast.success("Coding round configured");
      setExamId(data.exam._id);
      if (onConfigured) onConfigured(data.exam);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to configure coding round");
    }
  };

  const handleAddProblem = async (e) => {
    e.preventDefault();
    if (!examId) return;
    try {
      await customFetch.post(`/coding/${examId}/problems`, {
        title: problemForm.title,
        statement: problemForm.statement,
        difficulty: problemForm.difficulty,
        marks: Number(problemForm.marks),
        time_limit_ms: Number(problemForm.time_limit_ms),
        test_cases: problemForm.sample_output
          ? [{ input: problemForm.sample_input, expected_output: problemForm.sample_output, is_sample: true, weight: 1 }]
          : [],
      });
      toast.success("Coding problem added");
      setProblemForm({ title: "", statement: "", difficulty: "medium", marks: 20, time_limit_ms: 2000, sample_input: "", sample_output: "" });
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to add problem");
    }
  };

  const handleLifecycle = async (action) => {
    try {
      await customFetch.patch(`/coding/${examId}/lifecycle`, { action });
      toast.success(`Coding round ${action}d`);
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to update lifecycle");
    }
  };

  const handlePublish = async () => {
    try {
      await customFetch.post(`/coding/${examId}/publish-results`);
      toast.success("Coding results published");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to publish results");
    }
  };

  if (!examId) {
    return (
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
          <FiCode className="text-[#3730a3]" /> Configure Coding Round
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Title *</label>
            <input
              type="text"
              required
              value={configForm.title}
              onChange={(e) => setConfigForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Duration (minutes)</label>
            <input
              type="number"
              min="1"
              max="360"
              value={configForm.duration_minutes}
              onChange={(e) => setConfigForm((p) => ({ ...p, duration_minutes: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-3 text-xs font-semibold">
          {CODING_LANGUAGE_OPTIONS.map((lang) => (
            <label key={lang.value} className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={configForm.allowed_languages.includes(lang.value)}
                onChange={(e) =>
                  setConfigForm((p) => ({
                    ...p,
                    allowed_languages: e.target.checked
                      ? [...p.allowed_languages, lang.value]
                      : p.allowed_languages.filter((l) => l !== lang.value),
                  }))
                }
              />
              {lang.label}
            </label>
          ))}
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
          Create Coding Round
        </button>
      </form>
    );
  }

  const exam = dashboard?.exam;
  const stats = dashboard?.stats || {};

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
            {exam?.lifecycle_status || "CONFIGURED"}
          </span>
          <h3 className="text-lg font-extrabold text-slate-800 mt-1">{exam?.title}</h3>
          <p className="text-xs text-slate-500">
            {exam?.problems?.length || 0} Problems · {exam?.total_marks || 0} Marks · {exam?.timeLimit || 60} mins
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => handleLifecycle("open")} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1">
            <FiPlay className="w-3.5 h-3.5" /> Open
          </button>
          <button type="button" onClick={() => handleLifecycle("close")} className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1">
            <FiClock className="w-3.5 h-3.5" /> Close
          </button>
          <button type="button" onClick={handlePublish} className="px-3 py-1.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1">
            <FiAward className="w-3.5 h-3.5" /> Publish
          </button>
          <button type="button" onClick={handleRecalculateResults} className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold">
            Recalculate
          </button>
          <button type="button" onClick={handleExportReport} className="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold">
            Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Started", value: stats.totalStarted ?? 0 },
          { label: "Submitted", value: stats.totalSubmitted ?? 0 },
          { label: "Passed / Failed", value: `${stats.passed ?? 0} / ${stats.failed ?? 0}` },
          { label: "Submissions", value: stats.submissionCount ?? 0 },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-[11px] font-bold text-slate-500 uppercase">{item.label}</p>
            <p className="text-lg font-extrabold text-slate-800 mt-1">{item.value}</p>
          </div>
        ))}
      </div>

      <form onSubmit={handleAddProblem} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h4 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
          <FiPlus /> Add Coding Problem
        </h4>
        <input
          type="text"
          required
          placeholder="Problem Title"
          value={problemForm.title}
          onChange={(e) => setProblemForm((p) => ({ ...p, title: e.target.value }))}
          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
        />
        <textarea
          rows="3"
          required
          placeholder="Problem Statement"
          value={problemForm.statement}
          onChange={(e) => setProblemForm((p) => ({ ...p, statement: e.target.value }))}
          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Sample Input"
            value={problemForm.sample_input}
            onChange={(e) => setProblemForm((p) => ({ ...p, sample_input: e.target.value }))}
            className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Sample Expected Output"
            value={problemForm.sample_output}
            onChange={(e) => setProblemForm((p) => ({ ...p, sample_output: e.target.value }))}
            className="px-3 py-2 text-xs border border-slate-200 rounded-xl"
          />
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
          Add Problem
        </button>
      </form>

      {libraryProblems.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-slate-800">Import Problems from Library</h4>
            <button
              type="button"
              disabled={selectedLibIds.length === 0}
              onClick={handleAssignLibraryProblems}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50"
            >
              Import Selected ({selectedLibIds.length})
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto text-xs">
            {libraryProblems.map((lp) => (
              <label key={lp._id} className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedLibIds.includes(lp._id)}
                  onChange={(e) => {
                    setSelectedLibIds((prev) =>
                      e.target.checked ? [...prev, lp._id] : prev.filter((id) => id !== lp._id)
                    );
                  }}
                />
                <span className="font-semibold text-slate-800">{lp.title}</span>
                <span className="text-slate-500">({lp.difficulty})</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h4 className="text-sm font-extrabold text-slate-800">Schedule Assessment Window</h4>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="datetime-local"
            value={scheduleForm.window_start_at}
            onChange={(e) => setScheduleForm((s) => ({ ...s, window_start_at: e.target.value }))}
            className="px-3 py-1.5 rounded-xl border border-slate-200"
          />
          <input
            type="datetime-local"
            value={scheduleForm.window_end_at}
            onChange={(e) => setScheduleForm((s) => ({ ...s, window_end_at: e.target.value }))}
            className="px-3 py-1.5 rounded-xl border border-slate-200"
          />
          <button
            type="button"
            onClick={handleScheduleLifecycle}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
          >
            Schedule
          </button>
          <button
            type="button"
            onClick={() => handleLifecycle("cancel")}
            className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 font-bold"
          >
            Cancel Round
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h4 className="text-sm font-extrabold text-slate-800">Eligible & Assigned Candidates</h4>
        {eligibleCandidates.length > 0 && (
          <div className="space-y-2 border border-slate-200 rounded-xl p-3 bg-slate-50">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700">
                Eligible Applicants ({eligibleCandidates.length})
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedCandidateIds(
                      eligibleCandidates.filter((e) => !e.already_assigned).map((e) => e.student_id)
                    )
                  }
                  className="px-2.5 py-1 rounded bg-white border border-slate-300 text-slate-700 font-semibold"
                >
                  Select All Eligible
                </button>
                <button
                  type="button"
                  disabled={selectedCandidateIds.length === 0}
                  onClick={handleAssignSelectedCandidates}
                  className="px-3 py-1 rounded bg-emerald-600 text-white font-bold disabled:opacity-50"
                >
                  Assign Selected ({selectedCandidateIds.length})
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto text-xs">
              {eligibleCandidates.map((ec) => (
                <label key={ec.student_id} className="flex items-center gap-2 p-1.5 rounded bg-white border border-slate-200">
                  <input
                    type="checkbox"
                    disabled={ec.already_assigned}
                    checked={ec.already_assigned || selectedCandidateIds.includes(ec.student_id)}
                    onChange={(e) => {
                      setSelectedCandidateIds((prev) =>
                        e.target.checked
                          ? [...prev, ec.student_id]
                          : prev.filter((id) => id !== ec.student_id)
                      );
                    }}
                  />
                  <span className="font-medium text-slate-800">
                    {ec.student_name || ec.student_id}
                  </span>
                  <span className="text-slate-500">
                    {ec.academic_batch ? `(${ec.academic_batch})` : ""} {ec.application_status || ec.drive_outcome}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={candidateIdsInput}
            onChange={(e) => setCandidateIdsInput(e.target.value)}
            placeholder="Paste student IDs (comma-separated) to assign..."
            className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
          />
          <button
            type="button"
            onClick={handleAssignCandidates}
            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
          >
            Assign Candidates
          </button>
        </div>
        {candidates.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Score</th>
                  <th className="px-3 py-2">Qualification</th>
                  <th className="px-3 py-2">Override</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((c) => (
                  <tr key={c.student_id}>
                    <td className="px-3 py-2 font-medium">{c.student_name || c.student_id}</td>
                    <td className="px-3 py-2">{c.attempt_status}</td>
                    <td className="px-3 py-2">
                      {c.score}/{c.max_score} ({c.percentage}%)
                    </td>
                    <td className="px-3 py-2 font-semibold">
                      {c.passed === true ? "QUALIFIED" : c.passed === false ? "NOT_QUALIFIED" : "PENDING"}
                    </td>
                    <td className="px-3 py-2 flex gap-1">
                      <button
                        type="button"
                        onClick={() => handleOverrideCandidate(c.student_id, "SHORTLISTED")}
                        className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold"
                      >
                        Shortlist
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOverrideCandidate(c.student_id, "HOLD")}
                        className="px-2 py-1 rounded bg-amber-50 text-amber-700 font-semibold"
                      >
                        Hold
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOverrideCandidate(c.student_id, "REJECTED")}
                        className="px-2 py-1 rounded bg-rose-50 text-rose-700 font-semibold"
                      >
                        Reject
                      </button>
                      {c.attempt_status === "NOT_STARTED" && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCandidate(c.student_id)}
                          className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-semibold"
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default CodingRoundManager;
