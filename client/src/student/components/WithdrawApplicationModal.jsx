import React, { useEffect, useState } from "react";
import { FiAlertTriangle, FiX } from "react-icons/fi";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";

const WithdrawApplicationModal = ({ isOpen, onClose, application, onWithdrawn }) => {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (isOpen) {
      setReason("");
      setError("");
      setSubmitting(false);
    }
  }, [isOpen, application?._id]);

  if (!isOpen || !application) return null;

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (reason.trim().length > 1000) {
      setError("Withdrawal reason must be 1000 characters or fewer.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const { data } = await customFetch.post(`/application/${application._id}/withdraw`, {
        reason: reason.trim() || null,
      });
      toast.success(data?.msg || "Application withdrawn successfully.");
      if (onWithdrawn) onWithdrawn(data?.application || null);
      onClose();
    } catch (err) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.msg ||
        "Failed to withdraw application.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-rose-50/50">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <FiAlertTriangle className="w-4 h-4 text-rose-600" />
            Withdraw Application?
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-6 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Are you sure you want to withdraw your application for{" "}
            <span className="font-bold text-slate-800">
              {application.job_id?.job_title || "this opportunity"}
            </span>
            ? This action may prevent you from participating in this opportunity.
          </p>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
              Reason (optional)
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Accepted another offer"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700 focus:outline-none focus:border-rose-400"
            />
          </div>

          {error && (
            <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold transition"
            >
              {submitting ? "Withdrawing..." : "Withdraw Application"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default WithdrawApplicationModal;
