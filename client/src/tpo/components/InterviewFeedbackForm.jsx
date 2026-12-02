import React, { useState } from "react";
import { toast } from "react-toastify";
import { FiMessageSquare, FiSave, FiSend } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { FEEDBACK_RECOMMENDATION_OPTIONS, validateFeedbackForm } from "../../utils/interviewFeedback";

const InterviewFeedbackForm = ({ sessionId, requiredFields = ["strengths", "overall_comments"], onSaved }) => {
  const [form, setForm] = useState({
    strengths: "",
    improvement_areas: "",
    overall_comments: "",
    recommendation: "RECOMMEND",
    internal_notes: { observations: "", concerns: "", hiring_notes: "" },
    category_ratings: [],
  });
  const [submitting, setSubmitting] = useState(false);

  const handleAction = async (action) => {
    if (action === "submit") {
      const check = validateFeedbackForm(form, requiredFields);
      if (!check.valid) {
        toast.error(check.error);
        return;
      }
    }
    setSubmitting(true);
    try {
      await customFetch.post(`/interview-feedback/sessions/${sessionId}`, { ...form, action });
      toast.success(action === "submit" ? "Interview feedback submitted" : "Feedback draft saved");
      if (onSaved) onSaved();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to save feedback");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <h3 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
        <FiMessageSquare className="text-[#3730a3]" /> Interview Feedback
      </h3>

      <div className="space-y-3 text-xs">
        <div>
          <label className="block font-bold text-slate-700 mb-1">Strengths (Candidate-Visible)</label>
          <textarea
            rows="2"
            value={form.strengths}
            onChange={(e) => setForm((p) => ({ ...p, strengths: e.target.value }))}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl"
            placeholder="Key strengths observed..."
          />
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">Areas for Improvement (Candidate-Visible)</label>
          <textarea
            rows="2"
            value={form.improvement_areas}
            onChange={(e) => setForm((p) => ({ ...p, improvement_areas: e.target.value }))}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl"
            placeholder="Constructive improvement suggestions..."
          />
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">Overall Comments (Candidate-Visible)</label>
          <textarea
            rows="3"
            value={form.overall_comments}
            onChange={(e) => setForm((p) => ({ ...p, overall_comments: e.target.value }))}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl"
            placeholder="Overall interview summary..."
          />
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">Recommendation</label>
          <select
            value={form.recommendation}
            onChange={(e) => setForm((p) => ({ ...p, recommendation: e.target.value }))}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl"
          >
            {FEEDBACK_RECOMMENDATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
          <label className="block font-extrabold text-amber-900">Internal Evaluator Notes (Never visible to student)</label>
          <textarea
            rows="2"
            value={form.internal_notes.observations}
            onChange={(e) =>
              setForm((p) => ({ ...p, internal_notes: { ...p.internal_notes, observations: e.target.value } }))
            }
            className="w-full px-3 py-2 border border-amber-200 rounded-xl bg-white"
            placeholder="Private hiring observations..."
          />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleAction("draft")}
          className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold inline-flex items-center gap-1"
        >
          <FiSave /> Save Draft
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleAction("submit")}
          className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1"
        >
          <FiSend /> Submit Feedback
        </button>
      </div>
    </div>
  );
};

export default InterviewFeedbackForm;
