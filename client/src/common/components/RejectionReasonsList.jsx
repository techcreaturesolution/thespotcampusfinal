import React from "react";
import {
  formatEligibilityReasons,
  getEligibilityBadgeMeta,
  sanitizeStudentEligibilityDisplay,
} from "../../utils/eligibilityOperations";

export default function RejectionReasonsList({ result, studentView = false }) {
  if (!result) return null;

  const data = studentView
    ? sanitizeStudentEligibilityDisplay(result)
    : {
        status: result.effective_status || result.status || result.result || "UNCHECKED",
        ...formatEligibilityReasons(result),
      };

  const badge = getEligibilityBadgeMeta(data.status);

  if (data.reasons.length === 0 && data.missingFields.length === 0) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-600">
        <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${badge.badgeClass}`}>
          {badge.label}
        </span>
        <span>No rejection reasons recorded.</span>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">Eligibility Breakdown</span>
        <span className={`rounded-full border px-2 py-0.5 font-semibold ${badge.badgeClass}`}>
          {badge.label}
        </span>
      </div>

      {data.reasons.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-rose-700">
          {data.reasons.map((reason, idx) => (
            <li key={idx}>{reason}</li>
          ))}
        </ul>
      )}

      {data.missingFields.length > 0 && (
        <div className="text-amber-800">
          <span className="font-semibold">Incomplete Profile Fields: </span>
          {data.missingFields.join(", ")}
        </div>
      )}
    </div>
  );
}
