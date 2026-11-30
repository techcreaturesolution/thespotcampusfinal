import React, { useState } from "react";
import { toast } from "react-toastify";
import { FiCheckCircle, FiClock, FiEdit3, FiXCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import {
  JOB_LIFECYCLE_ACTIONS,
  getAvailableJobActions,
  getEffectiveJobStatus,
  getJobStatusBadgeMeta,
} from "../../utils/jobLifecycle";

const ACTION_ENDPOINT_MAP = Object.freeze({
  [JOB_LIFECYCLE_ACTIONS.APPROVE]: "approve-lifecycle",
  [JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES]: "request-changes",
  [JOB_LIFECYCLE_ACTIONS.REJECT]: "reject",
});

const ACTION_BUTTON_STYLES = Object.freeze({
  [JOB_LIFECYCLE_ACTIONS.APPROVE]: {
    className: "bg-emerald-600 hover:bg-emerald-700 text-white",
    Icon: FiCheckCircle,
  },
  [JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES]: {
    className: "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200",
    Icon: FiEdit3,
  },
  [JOB_LIFECYCLE_ACTIONS.REJECT]: {
    className: "bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200",
    Icon: FiXCircle,
  },
});

/**
 * Shared reviewer workflow controls (Approve / Request Changes / Reject + Lifecycle History)
 * for College, TPO, and Admin job review queues.
 */
const JobReviewActions = ({ job, role, onUpdated, onOpenHistory }) => {
  const [submittingAction, setSubmittingAction] = useState(null);
  const effectiveStatus = getEffectiveJobStatus(job);
  const badge = getJobStatusBadgeMeta(effectiveStatus);
  const actions = getAvailableJobActions(job, role).filter(
    (act) => ACTION_ENDPOINT_MAP[act.action],
  );

  const handleDecision = async (actionItem) => {
    if (submittingAction) return;

    let reason = "";
    if (actionItem.requiresReason) {
      const promptText =
        actionItem.action === JOB_LIFECYCLE_ACTIONS.REJECT
          ? "Reject this job? Enter rejection reason (min 3 characters):"
          : "Request changes for this job? Enter required changes (min 3 characters):";
      const entered = window.prompt(promptText);
      if (entered === null) return;
      reason = entered.trim();
      if (reason.length < 3) {
        toast.error("Please enter a reason of at least 3 characters.");
        return;
      }
    } else if (actionItem.confirmMessage) {
      if (!window.confirm(actionItem.confirmMessage)) return;
    }

    const endpointSlug = ACTION_ENDPOINT_MAP[actionItem.action];
    setSubmittingAction(actionItem.action);
    try {
      const { data } = await customFetch.post(`/jobs/${job._id}/${endpointSlug}`, {
        reason,
        expected_version: job.lifecycle_version || 1,
      });
      toast.success(data?.msg || `${actionItem.label} completed`);
      if (onUpdated) onUpdated();
    } catch (err) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.msg ||
          `Failed to ${actionItem.label.toLowerCase()}`,
      );
      if (err?.response?.status === 409 && onUpdated) {
        onUpdated();
      }
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span
        className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold border ${badge.className}`}
      >
        {badge.label}
      </span>

      {actions.map((act) => {
        const style = ACTION_BUTTON_STYLES[act.action] || {
          className: "bg-slate-100 text-slate-700",
          Icon: FiCheckCircle,
        };
        const Icon = style.Icon;
        const isBusy = submittingAction === act.action;
        return (
          <button
            key={act.action}
            type="button"
            disabled={Boolean(submittingAction)}
            onClick={() => handleDecision(act)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-sm disabled:opacity-50 ${style.className}`}
          >
            <Icon className="w-3.5 h-3.5" />
            {isBusy ? "Processing..." : act.label}
          </button>
        );
      })}

      {onOpenHistory && (
        <button
          type="button"
          onClick={() => onOpenHistory(job)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
          title="View Lifecycle & Approval History"
        >
          <FiClock className="w-3.5 h-3.5" /> History
        </button>
      )}
    </div>
  );
};

export default JobReviewActions;
