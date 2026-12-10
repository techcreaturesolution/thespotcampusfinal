import React, { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import { PERMISSIONS } from "../utils/roleUtils";

const EVALUATOR_MENTOR_CARDS = [
  { perm: PERMISSIONS.ASSIGNED_EXAM_EVALUATE, title: "Assigned Exam Evaluation", desc: "Evaluate only exams explicitly assigned to you.", to: "/dashboard/evaluator/assignments" },
  { perm: PERMISSIONS.ASSIGNED_INTERVIEW_EVALUATE, title: "Assigned Interview Evaluation", desc: "Conduct and score assigned interview panels.", to: "/dashboard/evaluator/assignments" },
  { perm: PERMISSIONS.CANDIDATE_SCORING, title: "Candidate Scoring", desc: "Submit rubric-based candidate scores.", to: "/dashboard/evaluator/assignments" },
  { perm: PERMISSIONS.INTERVIEW_FEEDBACK_WRITE, title: "Interview Feedback", desc: "Provide structured interview feedback.", to: "/dashboard/evaluator/assignments" },
  { perm: PERMISSIONS.ASSIGNED_STUDENT_MENTOR, title: "Assigned Student Mentoring", desc: "Guide students assigned to your mentorship roster.", to: "/dashboard/evaluator-mentor?tab=mentoring" },
  { perm: PERMISSIONS.CAREER_GUIDANCE_WRITE, title: "Career Guidance", desc: "Share career roadmaps and role preparation advice.", to: "/dashboard/evaluator-mentor?tab=guidance" },
  { perm: PERMISSIONS.IMPROVEMENT_PLAN_MANAGE, title: "Improvement Plans", desc: "Track student skill gaps and action plans.", to: "/dashboard/evaluator-mentor?tab=plans" },
  { perm: PERMISSIONS.EVALUATION_HISTORY_VIEW, title: "Evaluation History", desc: "Audit your completed exam and interview evaluations.", to: "/dashboard/evaluator-mentor?tab=history" },
];

export default function EvaluatorMentorDashboard({ permissions: propPerms, scope: propScope }) {
  const outlet = useOutletContext() || {};
  const [overview, setOverview] = useState(null);

  const permissions = propPerms || overview?.permissions || outlet.permissions || [];
  const scope = propScope || overview?.scope || outlet.scope || {};
  const permSet = new Set(permissions);

  useEffect(() => {
    customFetch
      .get("/rbac/evaluator-mentor/overview")
      .then(({ data }) => setOverview(data))
      .catch(() => {});
  }, []);

  const visibleCards = EVALUATOR_MENTOR_CARDS.filter((c) => permSet.has(c.perm));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="rounded-2xl border border-emerald-100 bg-white p-6 shadow-sm">
        <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          Evaluator &amp; Mentor
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Evaluation &amp; Mentoring Workspace</h1>
        <p className="mt-1 text-sm text-slate-500">
          Access is strictly limited to your assigned exams, interviews, and mentored students.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
          <span className="rounded bg-slate-100 px-2.5 py-1">
            Assigned Exams: {Array.isArray(scope.assignedExamIds) ? scope.assignedExamIds.length : 0}
          </span>
          <span className="rounded bg-slate-100 px-2.5 py-1">
            Assigned Interviews: {Array.isArray(scope.assignedInterviewIds) ? scope.assignedInterviewIds.length : 0}
          </span>
          <span className="rounded bg-slate-100 px-2.5 py-1">
            Assigned Students: {Array.isArray(scope.assignedStudentIds) ? scope.assignedStudentIds.length : 0}
          </span>
        </div>
      </div>

      {visibleCards.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
          No evaluation or mentoring permissions are assigned to your account.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleCards.map((card) => (
            <Link
              key={card.perm}
              to={card.to}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300 hover:shadow-md"
            >
              <div className="text-xs font-semibold uppercase tracking-wide text-emerald-600">
                {card.perm}
              </div>
              <h3 className="mt-1 text-base font-bold text-slate-900">{card.title}</h3>
              <p className="mt-1 text-xs text-slate-500">{card.desc}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
