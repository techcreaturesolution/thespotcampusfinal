import React from "react";
import RejectionReasonsList from "./RejectionReasonsList";

export default function StudentEligibilityResultCard({ evaluation }) {
  if (!evaluation) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-bold text-slate-900">Your Eligibility Status</h4>
        {evaluation.evaluated_at && (
          <span className="text-[11px] text-slate-500">
            Checked: {new Date(evaluation.evaluated_at).toLocaleString()}
          </span>
        )}
      </div>
      <RejectionReasonsList result={evaluation} studentView />
    </div>
  );
}
