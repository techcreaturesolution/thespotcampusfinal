import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCode, FiPlay, FiClock, FiAward, FiPlus } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { CODING_LANGUAGE_OPTIONS, validateCodingConfigForm } from "../../utils/codingRound";

const CodingRoundManager = ({ examId: initialExamId, placementDriveId, stageId, jobId, onConfigured }) => {
  const [examId, setExamId] = useState(initialExamId || "");
  const [dashboard, setDashboard] = useState(null);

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
      const { data } = await customFetch.get(`/coding/${idToLoad}/dashboard`);
      setDashboard(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load coding dashboard");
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
        <div className="flex gap-2">
          <button type="button" onClick={() => handleLifecycle("open")} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1">
            <FiPlay className="w-3.5 h-3.5" /> Open
          </button>
          <button type="button" onClick={() => handleLifecycle("close")} className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1">
            <FiClock className="w-3.5 h-3.5" /> Close
          </button>
          <button type="button" onClick={handlePublish} className="px-3 py-1.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1">
            <FiAward className="w-3.5 h-3.5" /> Publish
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
    </div>
  );
};

export default CodingRoundManager;
