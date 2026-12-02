import React, { useEffect, useState } from "react";
import { FiFileText, FiX, FiCheckCircle } from "react-icons/fi";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import {
  buildApplicationPayload,
  formatResumeUpdatedLabel,
  validateResumeSelection,
} from "../utils/resumeSelection";

const ApplyResumeModal = ({
  isOpen,
  onClose,
  job,
  placementDriveId = null,
  onSuccess,
  onPaymentRequired,
  onCvRequired,
  onDeadlinePassed,
}) => {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resumes, setResumes] = useState([]);
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    if (!isOpen || !job?._id) return;
    let active = true;
    setLoading(true);
    setSelectedResumeId("");
    setValidationError("");

    customFetch
      .get("/student/me/resumes")
      .then((res) => {
        if (!active) return;
        setResumes(res.data?.resumes || []);
      })
      .catch(() => {
        if (!active) return;
        setResumes([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, job?._id]);

  if (!isOpen || !job) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const check = validateResumeSelection(selectedResumeId, resumes);
    if (!check.valid) {
      setValidationError(check.error);
      return;
    }

    setValidationError("");
    setSubmitting(true);
    try {
      const payload = buildApplicationPayload({
        selectedResume: check.selected,
        placementDriveId,
      });
      await customFetch.post(`/application/${job._id}`, payload);
      toast.success("Application submitted successfully!");
      if (onSuccess) await onSuccess();
      onClose();
    } catch (error) {
      const data = error?.response?.data;
      if (data?.error === "payment_required") {
        toast.warning(data?.msg || "An active subscription plan is required to apply.");
        if (onPaymentRequired) onPaymentRequired();
      } else if (data?.error === "cv_required") {
        toast.warning(data?.msg || "Please configure or generate a resume before applying.");
        if (onCvRequired) onCvRequired();
      } else if (data?.code === "APPLICATION_DEADLINE_PASSED") {
        if (onDeadlinePassed) {
          onDeadlinePassed(data?.msg || "Applications for this opportunity are now closed.");
        } else {
          toast.error(data?.msg || "Applications for this opportunity are now closed.");
        }
        onClose();
      } else if (data?.code === "ALREADY_APPLIED" || data?.duplicateCode === "DUPLICATE_APPLICATION") {
        const msg = data?.message || data?.error || "You have already applied to this opportunity.";
        toast.info(msg);
        if (onSuccess) await onSuccess();
        onClose();
      } else if (data?.code === "ELIGIBILITY_CRITERIA_NOT_MET") {
        const reasons = Array.isArray(data?.rejection_reasons)
          ? data.rejection_reasons.map((r) => r.message || r.reason || r).filter(Boolean)
          : [];
        const msg =
          reasons.length > 0
            ? `Not eligible: ${reasons.join(" • ")}`
            : data?.error || "You do not meet the eligibility criteria for this opportunity";
        setValidationError(msg);
        toast.error(msg);
      } else {
        const msg = data?.error || data?.msg || "Failed to submit application";
        setValidationError(msg);
        toast.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FiFileText className="w-4 h-4 text-[#3730a3]" />
              Select Resume to Apply
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {job.job_title || "Opportunity"} — choose the resume for this application
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {loading ? (
            <p className="text-xs text-slate-500">Loading your resumes...</p>
          ) : resumes.length === 0 ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-2">
              <p className="font-bold">No active resumes found.</p>
              <p>Create a Resume Version or upload a Resume document in your profile before applying.</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {resumes.map((resume) => {
                const isSelected = String(selectedResumeId) === String(resume.id);
                return (
                  <label
                    key={resume.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      isSelected
                        ? "border-[#3730a3] bg-indigo-50/50"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="selected_application_resume"
                      value={resume.id}
                      checked={isSelected}
                      onChange={() => {
                        setSelectedResumeId(String(resume.id));
                        setValidationError("");
                      }}
                      className="mt-1 accent-[#3730a3]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-800 truncate">
                          {resume.name}
                        </span>
                        {resume.version && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                            {resume.version}
                          </span>
                        )}
                        {resume.isDefault && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            <FiCheckCircle className="w-3 h-3" /> Default
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {resume.fileName ? `${resume.fileName} • ` : ""}
                        {formatResumeUpdatedLabel(resume.updatedAt)}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          {validationError && (
            <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {validationError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || loading || resumes.length === 0}
              className="px-4 py-2 rounded-xl bg-[#3730a3] hover:bg-[#2e288a] disabled:opacity-50 text-white text-xs font-bold transition"
            >
              {submitting ? "Submitting..." : "Confirm & Apply"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ApplyResumeModal;
