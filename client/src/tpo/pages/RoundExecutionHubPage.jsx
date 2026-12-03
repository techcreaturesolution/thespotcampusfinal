import React, { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import AptitudeRoundManager from "../components/AptitudeRoundManager";
import CodingRoundManager from "../components/CodingRoundManager";
import GdRoundManager from "../components/GdRoundManager";
import TechnicalInterviewManager from "../components/TechnicalInterviewManager";
import EvaluatorAssignmentManager from "../components/EvaluatorAssignmentManager";
import InterviewSchedulerPanel from "../components/InterviewSchedulerPanel";

const ROUND_TYPE_ALIASES = {
  aptitude: "APTITUDE",
  aptitude_test: "APTITUDE",
  mcq: "MCQ",
  coding: "CODING",
  coding_test: "CODING",
  gd: "GROUP_DISCUSSION",
  group_discussion: "GROUP_DISCUSSION",
  "technical-interview": "TECHNICAL_INTERVIEW",
  technical_interview: "TECHNICAL_INTERVIEW",
  "hr-interview": "HR_INTERVIEW",
  hr_interview: "HR_INTERVIEW",
};

const ROUND_LABELS = {
  APTITUDE: "Aptitude Round",
  MCQ: "MCQ Round",
  CODING: "Coding Round",
  GROUP_DISCUSSION: "Group Discussion Round",
  TECHNICAL_INTERVIEW: "Technical Interview",
  HR_INTERVIEW: "HR Interview",
};

export default function RoundExecutionHubPage({ fixedRoundType = null, defaultTab = "stage" }) {
  const { roundType: paramRoundType, examId: paramExamId } = useParams();
  const [searchParams] = useSearchParams();

  const normalizedType = useMemo(() => {
    const raw = fixedRoundType || paramRoundType || searchParams.get("roundType") || "APTITUDE";
    const key = String(raw).trim().toLowerCase();
    return ROUND_TYPE_ALIASES[key] || String(raw).trim().toUpperCase();
  }, [fixedRoundType, paramRoundType, searchParams]);

  const [activeExamId, setActiveExamId] = useState(paramExamId || searchParams.get("examId") || "");
  const [activeTab, setActiveTab] = useState(defaultTab);

  const placementDriveId = searchParams.get("placementDriveId") || undefined;
  const stageId = searchParams.get("stageId") || undefined;
  const jobId = searchParams.get("jobId") || undefined;

  const isInterviewOrGd = ["TECHNICAL_INTERVIEW", "HR_INTERVIEW", "GROUP_DISCUSSION"].includes(
    normalizedType,
  );

  const handleConfigured = (exam) => {
    if (exam?._id) setActiveExamId(String(exam._id));
  };

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {ROUND_LABELS[normalizedType] || "Recruitment Round Management"}
          </h1>
          <p className="text-xs text-slate-500">
            Stage Kind: {normalizedType}
            {activeExamId ? ` • Exam/Round ID: ${activeExamId}` : ""}
          </p>
        </div>

        {activeExamId && (
          <div className="flex flex-wrap items-center gap-2">
            {isInterviewOrGd && (
              <Link
                to={`/dashboard/interviews/calendar/${activeExamId}`}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Calendar
              </Link>
            )}
            <Link
              to={`/dashboard/rounds/${activeExamId}/feedback`}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Feedback Review
            </Link>
            <Link
              to={`/dashboard/stages/${activeExamId}/decisions`}
              className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              Pass/Fail Decisions
            </Link>
            <Link
              to={`/dashboard/stages/${activeExamId}/advancement`}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Advancement
            </Link>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("stage")}
          className={`rounded-lg px-4 py-2 text-xs font-semibold ${
            activeTab === "stage"
              ? "bg-indigo-600 text-white"
              : "border border-slate-300 bg-white text-slate-700"
          }`}
        >
          Round Configuration & Attempts
        </button>
        <button
          type="button"
          disabled={!activeExamId}
          onClick={() => setActiveTab("evaluators")}
          className={`rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-40 ${
            activeTab === "evaluators"
              ? "bg-indigo-600 text-white"
              : "border border-slate-300 bg-white text-slate-700"
          }`}
        >
          Evaluator Assignment
        </button>
        {isInterviewOrGd && (
          <button
            type="button"
            disabled={!activeExamId}
            onClick={() => setActiveTab("scheduling")}
            className={`rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-40 ${
              activeTab === "scheduling"
                ? "bg-indigo-600 text-white"
                : "border border-slate-300 bg-white text-slate-700"
            }`}
          >
            Interview Scheduling
          </button>
        )}
      </div>

      {activeTab === "stage" && (
        <>
          {(normalizedType === "APTITUDE" || normalizedType === "MCQ") && (
            <AptitudeRoundManager
              examId={activeExamId}
              placementDriveId={placementDriveId}
              stageId={stageId}
              jobId={jobId}
              assessmentKind={normalizedType}
              onConfigured={handleConfigured}
            />
          )}
          {normalizedType === "CODING" && (
            <CodingRoundManager
              examId={activeExamId}
              placementDriveId={placementDriveId}
              stageId={stageId}
              jobId={jobId}
              onConfigured={handleConfigured}
            />
          )}
          {normalizedType === "GROUP_DISCUSSION" && (
            <GdRoundManager
              examId={activeExamId}
              placementDriveId={placementDriveId}
              stageId={stageId}
              jobId={jobId}
              onConfigured={handleConfigured}
            />
          )}
          {(normalizedType === "TECHNICAL_INTERVIEW" || normalizedType === "HR_INTERVIEW") && (
            <TechnicalInterviewManager
              examId={activeExamId}
              placementDriveId={placementDriveId}
              stageId={stageId}
              jobId={jobId}
              assessmentKind={normalizedType}
              onConfigured={handleConfigured}
            />
          )}
        </>
      )}

      {activeTab === "evaluators" && activeExamId && (
        <EvaluatorAssignmentManager examId={activeExamId} />
      )}

      {activeTab === "scheduling" && activeExamId && isInterviewOrGd && (
        <InterviewSchedulerPanel examId={activeExamId} />
      )}
    </div>
  );
}
