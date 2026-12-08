import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiAward, FiCalendar, FiCheckSquare, FiPlus, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const TRAINING_CATEGORIES = [
  "KNOWLEDGE_ASSESSMENT",
  "TOPIC_QUIZ",
  "MODULE_ASSESSMENT",
  "WEEKLY_ASSESSMENT",
  "MID_TRAINING",
  "FINAL_TRAINING",
  "PRACTICAL_ASSESSMENT",
  "SKILL_ASSESSMENT",
  "CODING_ASSESSMENT",
  "MOCK_TEST",
];

const INITIAL_FORM = {
  title: "",
  training_program_id: "",
  training_batch_id: "",
  training_category: "KNOWLEDGE_ASSESSMENT",
  evaluation_method: "AUTO",
  delivery_mode: "ONLINE",
  duration_minutes: 45,
  total_marks: 100,
  passing_marks: 40,
  max_attempts: 1,
  window_start_at: "",
  window_end_at: "",
  instructions: "",
};

const TrainingAssessmentPanel = ({ userRole = "TPO" }) => {
  const [programs, setPrograms] = useState([]);
  const [batches, setBatches] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);

  const [selectedAssessment, setSelectedAssessment] = useState(null);
  const [newQuestion, setNewQuestion] = useState({
    questionText: "",
    questionType: "single",
    marks: 10,
    optionA: "",
    optionB: "",
    correctIndex: 0,
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pRes, aRes, anRes] = await Promise.all([
        customFetch.get("/training/programs").catch(() => ({ data: { programs: [] } })),
        customFetch.get("/training/assessments").catch(() => ({ data: { assessments: [] } })),
        customFetch.get("/training/assessments/analytics").catch(() => ({ data: null })),
      ]);
      const progs = pRes.data?.programs || [];
      setPrograms(progs);
      setAssessments(aRes.data?.assessments || []);
      setAnalytics(anRes.data || null);
      if (!form.training_program_id && progs[0]?._id) {
        setForm((f) => ({ ...f, training_program_id: progs[0]._id }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!form.training_program_id) {
      setBatches([]);
      return;
    }
    customFetch
      .get(`/training/programs/${form.training_program_id}/batches`)
      .then((res) => setBatches(res.data?.batches || []))
      .catch(() => setBatches([]));
  }, [form.training_program_id]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/training/assessments", {
        ...form,
        duration_minutes: Number(form.duration_minutes),
        total_marks: Number(form.total_marks),
        passing_marks: Number(form.passing_marks),
        max_attempts: Number(form.max_attempts),
      });
      toast.success("Training assessment created");
      setForm(INITIAL_FORM);
      setShowCreate(false);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create assessment");
    }
  };

  const handleAddQuestion = async (e) => {
    e.preventDefault();
    if (!selectedAssessment) return;
    try {
      const options =
        newQuestion.questionType === "single" || newQuestion.questionType === "multiple"
          ? [
              { optionText: newQuestion.optionA, isCorrect: Number(newQuestion.correctIndex) === 0 },
              { optionText: newQuestion.optionB, isCorrect: Number(newQuestion.correctIndex) === 1 },
            ]
          : [];
      await customFetch.post(`/training/assessments/${selectedAssessment._id}/questions`, {
        questions: [
          {
            questionText: newQuestion.questionText,
            questionType: newQuestion.questionType,
            marks: Number(newQuestion.marks || 10),
            options,
          },
        ],
      });
      toast.success("Question added");
      setNewQuestion({ questionText: "", questionType: "single", marks: 10, optionA: "", optionB: "", correctIndex: 0 });
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to add question");
    }
  };

  const handleAssignBatch = async (exam) => {
    const batchId = exam.training_batch_id || form.training_batch_id;
    if (!batchId) {
      toast.error("Select a batch first");
      return;
    }
    try {
      const { data } = await customFetch.post(`/training/assessments/${exam._id}/assign`, { batch_id: batchId });
      toast.success(`Assigned to ${data.assignedCount} students`);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to assign batch");
    }
  };

  const handleAction = async (examId, action) => {
    try {
      await customFetch.post(`/training/assessments/${examId}/${action}`, {});
      toast.success(`Assessment ${action} completed`);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || `Failed to ${action}`);
    }
  };

  const overview = analytics?.overview;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiAward className="text-indigo-600" /> Training Assessments ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Create quizzes, practicals, and coding tests via the Exam Engine, assign to batches, and track performance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
        >
          <FiPlus /> {showCreate ? "Close Form" : "New Training Assessment"}
        </button>
      </div>

      {overview && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total / Published</div>
            <div className="text-xl font-bold text-slate-900">
              {overview.total_assessments} / {overview.published_assessments}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">Assigned Students</div>
            <div className="text-xl font-bold text-indigo-800">{overview.total_assigned_students}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Participation / Pass %</div>
            <div className="text-xl font-bold text-emerald-800">
              {overview.participation_percentage}% / {overview.pass_percentage}%
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Pending Evaluations</div>
            <div className="text-xl font-bold text-amber-800">{overview.pending_evaluations}</div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
            <div className="text-purple-700">Average Marks</div>
            <div className="text-xl font-bold text-purple-800">{overview.average_marks ?? "—"}</div>
          </div>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Assessment Title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <select
              value={form.training_program_id}
              onChange={(e) => setForm((f) => ({ ...f, training_program_id: e.target.value, training_batch_id: "" }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Select Training Program</option>
              {programs.map((p) => (
                <option key={p._id} value={p._id}>{p.title}</option>
              ))}
            </select>
            <select
              value={form.training_batch_id}
              onChange={(e) => setForm((f) => ({ ...f, training_batch_id: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Select Training Batch</option>
              {batches.map((b) => (
                <option key={b._id} value={b._id}>{b.batch_name} ({b.batch_code})</option>
              ))}
            </select>
            <select
              value={form.training_category}
              onChange={(e) => setForm((f) => ({ ...f, training_category: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              {TRAINING_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c.replace(/_/g, " ")}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <select
              value={form.evaluation_method}
              onChange={(e) => setForm((f) => ({ ...f, evaluation_method: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="AUTO">Auto (Objective)</option>
              <option value="MANUAL">Manual (Descriptive)</option>
              <option value="HYBRID">Hybrid</option>
              <option value="RUBRIC">Practical / Rubric</option>
            </select>
            <input
              type="number"
              min={1}
              required
              placeholder="Duration (min)"
              value={form.duration_minutes}
              onChange={(e) => setForm((f) => ({ ...f, duration_minutes: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="number"
              min={1}
              required
              placeholder="Total Marks"
              value={form.total_marks}
              onChange={(e) => setForm((f) => ({ ...f, total_marks: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="number"
              min={0}
              placeholder="Passing Marks"
              value={form.passing_marks}
              onChange={(e) => setForm((f) => ({ ...f, passing_marks: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="datetime-local"
              value={form.window_start_at}
              onChange={(e) => setForm((f) => ({ ...f, window_start_at: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
              title="Start Time"
            />
            <input
              type="datetime-local"
              value={form.window_end_at}
              onChange={(e) => setForm((f) => ({ ...f, window_end_at: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
              title="End Time"
            />
          </div>
          <div className="flex items-center gap-3">
            <input
              type="text"
              placeholder="Instructions for students"
              value={form.instructions}
              onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">
              Create Assessment
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-xs text-slate-500">Loading training assessments...</div>
      ) : (
        <div className="space-y-2">
          {assessments.map((exam) => (
            <div key={exam._id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-slate-900">{exam.title}</div>
                <div className="text-slate-500">
                  {exam.training_category} · {exam.evaluation_method} · Questions: {exam.questions?.length || 0} · Assigned: {exam.assigned_candidate_ids?.length || 0} · Status: <b>{exam.lifecycle_status}</b>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAssessment(exam)}
                  className="px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-semibold"
                >
                  <FiCheckSquare className="inline mr-1" /> Questions
                </button>
                <button
                  type="button"
                  onClick={() => handleAssignBatch(exam)}
                  className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold"
                >
                  <FiUsers className="inline mr-1" /> Assign Batch
                </button>
                {exam.lifecycle_status !== "PUBLISHED" && (
                  <button
                    type="button"
                    onClick={() => handleAction(exam._id, "publish")}
                    className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                  >
                    Publish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleAction(exam._id, "publish-results")}
                  className="px-2.5 py-1 rounded bg-purple-600 text-white font-semibold"
                >
                  Publish Results
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedAssessment && (
        <form onSubmit={handleAddQuestion} className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3 text-xs">
          <div className="font-bold text-slate-900">
            Add Question to: {selectedAssessment.title}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Question Text"
              value={newQuestion.questionText}
              onChange={(e) => setNewQuestion((q) => ({ ...q, questionText: e.target.value }))}
              className="md:col-span-2 px-3 py-1.5 rounded border border-slate-200 bg-white"
            />
            <select
              value={newQuestion.questionType}
              onChange={(e) => setNewQuestion((q) => ({ ...q, questionType: e.target.value }))}
              className="px-3 py-1.5 rounded border border-slate-200 bg-white"
            >
              <option value="single">Single Choice MCQ</option>
              <option value="multiple">Multiple Select MCQ</option>
              <option value="descriptive">Descriptive (Manual)</option>
              <option value="practical">Practical Evaluation</option>
            </select>
          </div>
          {(newQuestion.questionType === "single" || newQuestion.questionType === "multiple") && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="Option A"
                value={newQuestion.optionA}
                onChange={(e) => setNewQuestion((q) => ({ ...q, optionA: e.target.value }))}
                className="px-3 py-1.5 rounded border border-slate-200 bg-white"
              />
              <input
                type="text"
                required
                placeholder="Option B"
                value={newQuestion.optionB}
                onChange={(e) => setNewQuestion((q) => ({ ...q, optionB: e.target.value }))}
                className="px-3 py-1.5 rounded border border-slate-200 bg-white"
              />
              <select
                value={newQuestion.correctIndex}
                onChange={(e) => setNewQuestion((q) => ({ ...q, correctIndex: Number(e.target.value) }))}
                className="px-3 py-1.5 rounded border border-slate-200 bg-white"
              >
                <option value={0}>Option A is Correct</option>
                <option value={1}>Option B is Correct</option>
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSelectedAssessment(null)}
              className="px-3 py-1.5 rounded bg-slate-200 text-slate-700 font-semibold"
            >
              Close
            </button>
            <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-bold">
              Add Question
            </button>
          </div>
        </form>
      )}

      {analytics?.batch_analytics?.length > 0 && (
        <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2">
          <div className="font-bold text-slate-800 flex items-center gap-1">
            <FiCalendar className="text-indigo-600" /> Batch-Wise Assessment Performance
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {analytics.batch_analytics.map((b) => (
              <div key={b.batch_id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-900">{b.batch_name}</div>
                <div className="text-slate-600">
                  Attempted: {b.attempted_students}/{b.eligible_students} · Pass: {b.pass_count} · Avg: {b.average_marks ?? "—"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default TrainingAssessmentPanel;
