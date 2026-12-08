import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheckCircle, FiClipboard, FiSend, FiUpload, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const TRAINING_ASSIGNMENT_TYPES = [
  "PRACTICAL_TASK",
  "CODING_TASK",
  "RESEARCH_TASK",
  "CASE_STUDY",
  "PROJECT_WORK",
  "WRITTEN_ASSIGNMENT",
  "PRESENTATION",
  "GROUP_ASSIGNMENT",
];

const INITIAL_FORM = {
  title: "",
  assignment_code: "",
  training_program_id: "",
  training_batch_id: "",
  assignment_type: "PRACTICAL_TASK",
  difficulty_level: "medium",
  total_marks: 100,
  passing_marks: 40,
  start_at: "",
  due_at: "",
  late_due_at: "",
  allow_late_submission: false,
  allow_resubmission: true,
  max_attempts: 2,
  max_file_size_mb: 10,
  description: "",
  instructions: "",
  expected_output: "",
  evaluation_criteria: "",
};

const TrainingAssignmentPanel = ({ userRole = "TPO" }) => {
  const [programs, setPrograms] = useState([]);
  const [batches, setBatches] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [refFile, setRefFile] = useState(null);

  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [distPreview, setDistPreview] = useState(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [subFilter, setSubFilter] = useState("");
  const [activeSubmission, setActiveSubmission] = useState(null);
  const [subHistory, setSubHistory] = useState(null);
  const [evalForm, setEvalForm] = useState({
    marks_obtained: "",
    decision: "APPROVED",
    comment: "",
    detailed_feedback: "",
    is_draft: false,
    publish_results: true,
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pRes, aRes, anRes] = await Promise.all([
        customFetch.get("/training/programs").catch(() => ({ data: { programs: [] } })),
        customFetch.get("/assignments?module_scope=TRAINING").catch(() => ({ data: { assignments: [] } })),
        customFetch.get("/assignments/training/analytics").catch(() => ({ data: null })),
      ]);
      const progs = pRes.data?.programs || [];
      setPrograms(progs);
      setAssignments(aRes.data?.assignments || []);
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
      const { data } = await customFetch.post("/assignments", {
        ...form,
        module_scope: "TRAINING",
        total_marks: Number(form.total_marks),
        passing_marks: Number(form.passing_marks),
        max_attempts: Number(form.max_attempts),
        max_file_size_mb: Number(form.max_file_size_mb),
      });
      const created = data?.assignment;
      if (created?._id && refFile) {
        const fd = new FormData();
        fd.append("documents", refFile);
        fd.append("is_reference_material", "true");
        await customFetch.post(`/assignments/${created._id}/attachments`, fd).catch(() => {});
      }
      toast.success("Training assignment created");
      setForm(INITIAL_FORM);
      setRefFile(null);
      setShowCreate(false);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create training assignment");
    }
  };

  const inspectAssignment = async (a) => {
    setSelectedAssignment(a);
    setActiveSubmission(null);
    setSubHistory(null);
    try {
      const [subRes, prevRes] = await Promise.all([
        customFetch.get(`/assignments/${a._id}/submissions`),
        a.training_batch_id
          ? customFetch.post(`/assignments/${a._id}/distribute/preview`, { batch_id: a.training_batch_id }).catch(() => ({ data: null }))
          : Promise.resolve({ data: null }),
      ]);
      setSubmissions(subRes.data?.submissions || []);
      setDistPreview(prevRes.data || null);
      setSelectedStudentIds([]);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load assignment details");
    }
  };

  const handleDistribute = async (publishNow = true) => {
    if (!selectedAssignment) return;
    const batchId = selectedAssignment.training_batch_id || form.training_batch_id;
    if (!batchId) {
      toast.error("Select a training batch first");
      return;
    }
    try {
      const { data } = await customFetch.post(`/assignments/${selectedAssignment._id}/distribute`, {
        batch_id: batchId,
        student_ids: selectedStudentIds.length > 0 ? selectedStudentIds : undefined,
        publish_now: publishNow,
      });
      toast.success(`Distributed to ${data.allocatedCount} students`);
      await loadAll();
      await inspectAssignment(selectedAssignment);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Distribution failed");
    }
  };

  const handleLifecycle = async (assignmentId, action) => {
    try {
      await customFetch.post(`/assignments/${assignmentId}/${action}`, {});
      toast.success(`Assignment ${action} completed`);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || `Failed to ${action}`);
    }
  };

  const openSubmissionReview = async (sub) => {
    setActiveSubmission(sub);
    setEvalForm({
      marks_obtained: sub.marks_obtained ?? "",
      decision: "APPROVED",
      comment: "",
      detailed_feedback: "",
      is_draft: false,
      publish_results: true,
    });
    try {
      const sid = sub.student_id?._id || sub.student_id;
      const { data } = await customFetch.get(`/assignments/${selectedAssignment._id}/submissions/${sid}/history`);
      setSubHistory(data);
    } catch {
      setSubHistory(null);
    }
  };

  const handleEvaluate = async (e) => {
    e.preventDefault();
    if (!activeSubmission) return;
    try {
      await customFetch.post(`/assignments/submissions/${activeSubmission._id}/evaluate`, {
        marks_obtained: Number(evalForm.marks_obtained || 0),
        decision: evalForm.decision,
        comment: evalForm.comment,
        detailed_feedback: evalForm.detailed_feedback,
        is_draft: evalForm.is_draft,
        publish_results: evalForm.publish_results,
      });
      toast.success(evalForm.is_draft ? "Draft evaluation saved" : "Evaluation saved");
      await inspectAssignment(selectedAssignment);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Evaluation failed");
    }
  };

  const summary = analytics?.summary;
  const filteredSubs = submissions.filter((s) => (!subFilter ? true : s.status === subFilter));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiClipboard className="text-indigo-600" /> Training Assignments ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Create training tasks, distribute to batches or selected students, evaluate submissions, and track analytics.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
        >
          {showCreate ? "Close Form" : "+ New Training Assignment"}
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total Assignments</div>
            <div className="text-xl font-bold text-slate-900">{summary.total_assignments}</div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">Assigned Students</div>
            <div className="text-xl font-bold text-indigo-800">{summary.total_assigned_students}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Submissions / Evaluated</div>
            <div className="text-xl font-bold text-emerald-800">
              {summary.total_submissions} / {summary.evaluated_submissions}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Pending / Late</div>
            <div className="text-xl font-bold text-amber-800">
              {summary.pending_submissions} / {summary.late_submissions}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
            <div className="text-purple-700">Completion / Avg Marks</div>
            <div className="text-xl font-bold text-purple-800">
              {summary.completion_percentage}% / {summary.average_marks ?? "—"}
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Assignment Title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="text"
              required
              placeholder="Code (e.g. TRG-DSA-01)"
              value={form.assignment_code}
              onChange={(e) => setForm((f) => ({ ...f, assignment_code: e.target.value }))}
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
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <select
              value={form.assignment_type}
              onChange={(e) => setForm((f) => ({ ...f, assignment_type: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              {TRAINING_ASSIGNMENT_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, " ")}</option>
              ))}
            </select>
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
              value={form.start_at}
              onChange={(e) => setForm((f) => ({ ...f, start_at: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
              title="Start Date"
            />
            <input
              type="datetime-local"
              required
              value={form.due_at}
              onChange={(e) => setForm((f) => ({ ...f, due_at: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
              title="Submission Deadline"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <textarea
              rows={2}
              placeholder="Instructions & Expected Output"
              value={form.instructions}
              onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <textarea
              rows={2}
              placeholder="Evaluation Criteria / Remarks"
              value={form.evaluation_criteria}
              onChange={(e) => setForm((f) => ({ ...f, evaluation_criteria: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.allow_late_submission}
                onChange={(e) => setForm((f) => ({ ...f, allow_late_submission: e.target.checked }))}
              />
              Allow Late Submission
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={form.allow_resubmission}
                onChange={(e) => setForm((f) => ({ ...f, allow_resubmission: e.target.checked }))}
              />
              Allow Resubmission
            </label>
            <label className="inline-flex items-center gap-1.5">
              <FiUpload /> Reference File:
              <input type="file" onChange={(e) => setRefFile(e.target.files?.[0] || null)} />
            </label>
            <button type="submit" className="ml-auto px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">
              Create Assignment
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-xs text-slate-500">Loading training assignments...</div>
      ) : (
        <div className="space-y-2">
          {assignments.map((a) => (
            <div key={a._id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-slate-900">
                  {a.title} <span className="text-slate-400">({a.assignment_code})</span>
                </div>
                <div className="text-slate-500">
                  {a.assignment_type} · Status: <b>{a.status}</b> · Due: {new Date(a.due_at).toLocaleString()} · Marks: {a.total_marks}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {a.status === "DRAFT" && (
                  <button
                    type="button"
                    onClick={() => handleLifecycle(a._id, "publish")}
                    className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                  >
                    Publish
                  </button>
                )}
                {!["CANCELLED", "ARCHIVED"].includes(a.status) && (
                  <button
                    type="button"
                    onClick={() => handleLifecycle(a._id, "cancel")}
                    className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 font-semibold"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleLifecycle(a._id, "publish-results")}
                  className="px-2.5 py-1 rounded bg-purple-600 text-white font-semibold"
                >
                  Publish Results
                </button>
                <button
                  type="button"
                  onClick={() => inspectAssignment(a)}
                  className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold"
                >
                  Distribute & Evaluate
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedAssignment && (
        <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-slate-900 text-sm">
              Manage: {selectedAssignment.title}
            </h4>
            <div className="flex items-center gap-2">
              {distPreview && (
                <span className="text-slate-600">
                  <FiUsers className="inline mr-1" />
                  Eligible: <b>{distPreview.target_count}</b> (New: {distPreview.new_recipients_count})
                </span>
              )}
              <button
                type="button"
                onClick={() => handleDistribute(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
              >
                <FiSend /> Distribute to Batch{selectedStudentIds.length > 0 ? ` (${selectedStudentIds.length} Selected)` : ""}
              </button>
            </div>
          </div>

          {distPreview?.eligible_students?.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {distPreview.eligible_students.map((st) => {
                const checked = selectedStudentIds.includes(st.student_id);
                return (
                  <label key={st.student_id} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedStudentIds((prev) =>
                          e.target.checked ? [...prev, st.student_id] : prev.filter((id) => id !== st.student_id),
                        )
                      }
                    />
                    {st.student_name}
                  </label>
                );
              })}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Submissions ({filteredSubs.length})</span>
              <select
                value={subFilter}
                onChange={(e) => setSubFilter(e.target.value)}
                className="px-2 py-1 rounded border border-slate-200 bg-white"
              >
                <option value="">All Statuses</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="LATE_SUBMITTED">Late Submitted</option>
                <option value="RESUBMITTED">Resubmitted</option>
                <option value="EVALUATED">Evaluated</option>
                <option value="RESUBMISSION_REQUESTED">Resubmission Requested</option>
              </select>
            </div>
            {filteredSubs.map((sub) => (
              <div key={sub._id} className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="font-semibold">{sub.student_id?.student_name || sub.student_id}</span>
                  {" · "}
                  <span className="text-slate-500">Attempt #{sub.attempt_number} · {sub.status}</span>
                  {sub.marks_obtained !== null && sub.marks_obtained !== undefined && (
                    <span className="ml-2 font-bold text-emerald-700">Marks: {sub.marks_obtained}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openSubmissionReview(sub)}
                  className="px-2.5 py-1 rounded bg-slate-900 text-white font-semibold"
                >
                  Review & Evaluate
                </button>
              </div>
            ))}
          </div>

          {activeSubmission && (
            <form onSubmit={handleEvaluate} className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
              <div className="font-bold text-slate-900 flex items-center gap-1">
                <FiCheckCircle className="text-emerald-600" /> Evaluate Submission (Attempt #{activeSubmission.attempt_number})
              </div>
              {activeSubmission.text_response && (
                <div className="p-2 rounded bg-slate-50 text-slate-700 whitespace-pre-wrap">
                  {activeSubmission.text_response}
                </div>
              )}
              {subHistory?.versions?.length > 0 && (
                <div className="text-[11px] text-slate-500">
                  Submission Versions: {subHistory.versions.map((v) => `#${v.attempt_number}`).join(", ")}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  type="number"
                  min={0}
                  max={selectedAssignment.total_marks}
                  required
                  placeholder={`Marks (0-${selectedAssignment.total_marks})`}
                  value={evalForm.marks_obtained}
                  onChange={(e) => setEvalForm((f) => ({ ...f, marks_obtained: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200"
                />
                <select
                  value={evalForm.decision}
                  onChange={(e) => setEvalForm((f) => ({ ...f, decision: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200"
                >
                  <option value="APPROVED">Approve</option>
                  <option value="RESUBMISSION_REQUESTED">Request Resubmission</option>
                  <option value="REJECTED">Reject</option>
                </select>
                <input
                  type="text"
                  placeholder="Trainer Remarks"
                  value={evalForm.comment}
                  onChange={(e) => setEvalForm((f) => ({ ...f, comment: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200"
                />
              </div>
              <textarea
                rows={2}
                placeholder="Detailed Feedback"
                value={evalForm.detailed_feedback}
                onChange={(e) => setEvalForm((f) => ({ ...f, detailed_feedback: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded border border-slate-200"
              />
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={evalForm.publish_results}
                    onChange={(e) => setEvalForm((f) => ({ ...f, publish_results: e.target.checked }))}
                  />
                  Publish Marks & Feedback Immediately
                </label>
                <button type="submit" className="ml-auto px-3 py-1.5 rounded bg-emerald-600 text-white font-bold">
                  Save Evaluation
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {analytics?.batch_analytics?.length > 0 && (
        <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2">
          <div className="font-bold text-slate-800">Batch-Wise Assignment Analytics</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {analytics.batch_analytics.map((b) => (
              <div key={b.batch_id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-900">{b.batch_name}</div>
                <div className="text-slate-600">
                  Assignments: {b.assignment_count} · Completion: {b.completion_percentage}% · Avg Marks: {b.average_marks ?? "—"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default TrainingAssignmentPanel;
