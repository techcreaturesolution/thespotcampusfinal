/**
 * S3-01 — Job Lifecycle Management
 * Shared frontend lifecycle constants, badge styles, and allowed-action resolver.
 * Backend enforces all authorization and transition rules independently.
 */

export const JOB_LIFECYCLE_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  REVIEW: "REVIEW",
  APPROVED: "APPROVED",
  PUBLISHED: "PUBLISHED",
  PAUSED: "PAUSED",
  HIRING_COMPLETED: "HIRING_COMPLETED",
  CLOSED: "CLOSED",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED",
  ARCHIVED: "ARCHIVED",
});

export const JOB_LIFECYCLE_ACTIONS = Object.freeze({
  SUBMIT_APPROVAL: "SUBMIT_APPROVAL",
  SUBMIT_REVIEW: "SUBMIT_REVIEW",
  APPROVE: "APPROVE",
  REQUEST_CHANGES: "REQUEST_CHANGES",
  REJECT: "REJECT",
  PUBLISH: "PUBLISH",
  UNPUBLISH: "UNPUBLISH",
  REPUBLISH: "REPUBLISH",
  PAUSE: "PAUSE",
  RESUME: "RESUME",
  COMPLETE_HIRING: "COMPLETE_HIRING",
  CLOSE: "CLOSE",
  CANCEL: "CANCEL",
  ARCHIVE: "ARCHIVE",
});

export const JOB_STATUS_BADGE_MAP = Object.freeze({
  [JOB_LIFECYCLE_STATUS.DRAFT]: {
    label: "Draft",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
  [JOB_LIFECYCLE_STATUS.REVIEW]: {
    label: "Under Review",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  [JOB_LIFECYCLE_STATUS.APPROVED]: {
    label: "Approved",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  [JOB_LIFECYCLE_STATUS.PUBLISHED]: {
    label: "Published",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  [JOB_LIFECYCLE_STATUS.PAUSED]: {
    label: "Paused",
    className: "bg-orange-50 text-orange-700 border-orange-200",
  },
  [JOB_LIFECYCLE_STATUS.HIRING_COMPLETED]: {
    label: "Hiring Completed",
    className: "bg-teal-50 text-teal-700 border-teal-200",
  },
  [JOB_LIFECYCLE_STATUS.CLOSED]: {
    label: "Closed",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  [JOB_LIFECYCLE_STATUS.EXPIRED]: {
    label: "Expired",
    className: "bg-rose-50 text-rose-700 border-rose-200",
  },
  [JOB_LIFECYCLE_STATUS.CANCELLED]: {
    label: "Cancelled",
    className: "bg-rose-50 text-rose-700 border-rose-200",
  },
  [JOB_LIFECYCLE_STATUS.ARCHIVED]: {
    label: "Archived",
    className: "bg-slate-200 text-slate-600 border-slate-300",
  },
});

export function getEffectiveJobStatus(job) {
  if (!job) return JOB_LIFECYCLE_STATUS.DRAFT;
  if (job.lifecycle_status === "PENDING_APPROVAL") {
    return JOB_LIFECYCLE_STATUS.REVIEW;
  }
  if (job.lifecycle_status && JOB_STATUS_BADGE_MAP[job.lifecycle_status]) {
    return job.lifecycle_status;
  }
  return job.job_status === "0"
    ? JOB_LIFECYCLE_STATUS.CLOSED
    : JOB_LIFECYCLE_STATUS.PUBLISHED;
}

export function getJobStatusBadgeMeta(status) {
  return (
    JOB_STATUS_BADGE_MAP[status] || {
      label: status || "Unknown",
      className: "bg-slate-100 text-slate-600 border-slate-200",
    }
  );
}

/**
 * Returns UX lifecycle actions available for a given job and user role.
 */
export function getAvailableJobActions(job, role) {
  const status = getEffectiveJobStatus(job);
  const actions = [];

  const isCompanySide = ["Admin", "Company", "Recruiter"].includes(role);
  const isApprover = ["Admin", "TPO", "College"].includes(role);

  if (status === JOB_LIFECYCLE_STATUS.DRAFT) {
    if (isCompanySide) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.SUBMIT_REVIEW,
        label: "Submit for Review",
        tone: "primary",
        requiresReason: false,
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.CANCEL,
        label: "Cancel",
        tone: "danger",
        requiresReason: true,
        confirmMessage: "Cancel this draft job?",
      });
    }
  } else if (status === JOB_LIFECYCLE_STATUS.REVIEW) {
    if (isApprover) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.APPROVE,
        label: "Approve",
        tone: "success",
        requiresReason: false,
        confirmMessage: "Approve this opportunity for publication?",
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES,
        label: "Request Changes",
        tone: "warning",
        requiresReason: true,
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.REJECT,
        label: "Reject",
        tone: "danger",
        requiresReason: true,
      });
    }
    if (isCompanySide) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.CANCEL,
        label: "Cancel",
        tone: "danger",
        requiresReason: true,
        confirmMessage: "Cancel this opportunity under review?",
      });
    }
  } else if (status === JOB_LIFECYCLE_STATUS.APPROVED) {
    if (isCompanySide) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.PUBLISH,
        label: "Publish",
        tone: "success",
        requiresReason: false,
      });
    }
  } else if (status === JOB_LIFECYCLE_STATUS.PUBLISHED) {
    if (isCompanySide) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.PAUSE,
        label: "Pause / Unpublish",
        tone: "warning",
        requiresReason: false,
        confirmMessage:
          "Unpublish this job from public discovery? Existing applications and history will be preserved.",
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING,
        label: "Hiring Completed",
        tone: "primary",
        requiresReason: false,
        confirmMessage: "Mark hiring completed for this opportunity? Applications will close while preserving all records.",
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.CLOSE,
        label: "Close",
        tone: "neutral",
        requiresReason: true,
        confirmMessage: "Close this job opening? Existing applications will be preserved.",
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.CANCEL,
        label: "Cancel",
        tone: "danger",
        requiresReason: true,
        confirmMessage: "Cancel this job opening?",
      });
    }
  } else if (status === JOB_LIFECYCLE_STATUS.PAUSED) {
    if (isCompanySide) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.RESUME,
        label: "Republish / Resume",
        tone: "success",
        requiresReason: false,
      });
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.CLOSE,
        label: "Close",
        tone: "neutral",
        requiresReason: true,
        confirmMessage: "Close this paused job?",
      });
    }
  } else if (
    [
      JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
      JOB_LIFECYCLE_STATUS.CLOSED,
      JOB_LIFECYCLE_STATUS.EXPIRED,
      JOB_LIFECYCLE_STATUS.CANCELLED,
    ].includes(
      status,
    )
  ) {
    if (isCompanySide) {
      actions.push({
        action: JOB_LIFECYCLE_ACTIONS.ARCHIVE,
        label: "Archive",
        tone: "neutral",
        requiresReason: false,
        confirmMessage: "Archive this job? Archived jobs become read-only historical records.",
      });
    }
  }

  return actions;
}
