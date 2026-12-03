import React, { useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";
import { validateOfferForm } from "../../utils/offer";

export default function OfferCreateModal({
  isOpen,
  onClose,
  application,
  existingOffer = null,
  onSaved,
}) {
  const [step, setStep] = useState("edit");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState(() => ({
    job_title: existingOffer?.job_title || application?.job_id?.job_title || "",
    employment_type: existingOffer?.employment_type || application?.job_id?.job_type || "FULL_TIME",
    department: existingOffer?.department || "",
    location: existingOffer?.location || application?.job_id?.job_location?.city || "",
    work_mode: existingOffer?.work_mode || application?.job_id?.job_work_mode || "ONSITE",
    joining_location: existingOffer?.joining_location || "",
    joining_date: existingOffer?.joining_date
      ? String(existingOffer.joining_date).slice(0, 10)
      : "",
    reporting_manager: existingOffer?.reporting_manager || "",
    ctc: existingOffer?.ctc ?? "",
    fixed_compensation: existingOffer?.fixed_compensation ?? "",
    variable_compensation: existingOffer?.variable_compensation ?? "",
    stipend: existingOffer?.stipend ?? "",
    bonus: existingOffer?.bonus ?? "",
    currency: existingOffer?.currency || "INR",
    terms_notes: existingOffer?.terms_notes || "",
  }));

  if (!isOpen) return null;

  const candidateName =
    existingOffer?.offer_snapshot?.candidate_name ||
    application?.student_id?.student_name ||
    application?.student_id?.name ||
    "Selected Candidate";
  const companyName =
    existingOffer?.offer_snapshot?.company_name ||
    application?.job_id?.job_company_id?.company_name ||
    "Company";
  const driveName =
    existingOffer?.offer_snapshot?.placement_drive_name ||
    application?.placement_drive_id?.name ||
    "—";

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handlePreview = (e) => {
    e.preventDefault();
    setError("");
    const check = validateOfferForm(form);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    setStep("preview");
  };

  const handleSubmit = async (saveAsDraft = true) => {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const payload = {
        ...form,
        ctc: Number(form.ctc || 0),
        fixed_compensation: Number(form.fixed_compensation || 0),
        variable_compensation: Number(form.variable_compensation || 0),
        stipend: Number(form.stipend || 0),
        bonus: Number(form.bonus || 0),
        save_as_draft: saveAsDraft,
      };

      let res;
      if (existingOffer?._id) {
        res = await customFetch.patch(`/offers/${existingOffer._id}`, {
          ...payload,
          expected_version: existingOffer.offer_version,
        });
        toast.success("Offer draft updated");
      } else {
        res = await customFetch.post("/offers", {
          ...payload,
          application_id: application?._id,
          idempotency_key: `offer-${application?._id}-${Date.now()}`,
        });
        toast.success(saveAsDraft ? "Offer draft saved" : "Offer created");
      }

      if (onSaved) onSaved(res.data?.offer);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to save offer");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {existingOffer ? `Edit Offer (${existingOffer.offer_number})` : "Create Offer (DRAFT)"}
            </h2>
            <p className="text-xs text-slate-500">
              Read-only verified candidate, company, and opportunity context
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600"
          >
            Close
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
          <div>
            <span className="block font-semibold text-slate-500">Candidate</span>
            <span className="font-bold text-slate-900">{candidateName}</span>
          </div>
          <div>
            <span className="block font-semibold text-slate-500">Company</span>
            <span className="font-bold text-slate-900">{companyName}</span>
          </div>
          <div>
            <span className="block font-semibold text-slate-500">Placement Drive</span>
            <span className="font-bold text-slate-900">{driveName}</span>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {step === "edit" ? (
          <form onSubmit={handlePreview} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Job Title *</label>
                <input
                  type="text"
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.job_title}
                  onChange={(e) => handleChange("job_title", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Joining Location</label>
                <input
                  type="text"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.joining_location}
                  onChange={(e) => handleChange("joining_location", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Joining Date</label>
                <input
                  type="date"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.joining_date}
                  onChange={(e) => handleChange("joining_date", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Work Mode</label>
                <input
                  type="text"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.work_mode}
                  onChange={(e) => handleChange("work_mode", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Total CTC</label>
                <input
                  type="number"
                  min="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.ctc}
                  onChange={(e) => handleChange("ctc", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Fixed Compensation</label>
                <input
                  type="number"
                  min="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.fixed_compensation}
                  onChange={(e) => handleChange("fixed_compensation", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Variable / Bonus</label>
                <input
                  type="number"
                  min="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.variable_compensation}
                  onChange={(e) => handleChange("variable_compensation", e.target.value)}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Stipend (if applicable)</label>
                <input
                  type="number"
                  min="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={form.stipend}
                  onChange={(e) => handleChange("stipend", e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Offer Terms / Notes</label>
              <textarea
                rows={2}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                value={form.terms_notes}
                onChange={(e) => handleChange("terms_notes", e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700"
              >
                Preview Offer
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-indigo-900">Offer Preview</span>
                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-800">
                  DRAFT
                </span>
              </div>
              <p>
                <strong>Role:</strong> {form.job_title} ({form.employment_type} • {form.work_mode})
              </p>
              <p>
                <strong>Compensation:</strong> {form.currency} {form.ctc || 0} CTC (Fixed:{" "}
                {form.fixed_compensation || 0}, Variable: {form.variable_compensation || 0}, Stipend:{" "}
                {form.stipend || 0})
              </p>
              <p>
                <strong>Joining:</strong> {form.joining_date || "TBD"} at{" "}
                {form.joining_location || form.location || "TBD"}
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStep("edit")}
                className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700"
              >
                Back to Edit
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(true)}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? "Saving..." : "Save Offer Draft"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
