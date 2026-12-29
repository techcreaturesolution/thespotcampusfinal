import React, { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import customFetch from "../../utils/customFetch";
import { PERMISSIONS } from "../utils/roleUtils";

const MODULE_CARDS = [
  { perm: PERMISSIONS.EXAM_MANAGE, title: "Exam Management", desc: "Create and schedule placement exams within your college/department scope.", to: "/dashboard/admin/preparation/mock-tests" },
  { perm: PERMISSIONS.QUESTION_BANK_MANAGE, title: "Question Bank", desc: "Curate and categorize assessment questions.", to: "/dashboard/admin/preparation/questions" },
  { perm: PERMISSIONS.TEST_SERIES_MANAGE, title: "Test Series", desc: "Organize structured multi-test preparation series.", to: "/dashboard/tpo/practice-hub" },
  { perm: PERMISSIONS.PRACTICE_TEST_MANAGE, title: "Practice Tests", desc: "Configure scheduled and topic-wise practice tests.", to: "/dashboard/tpo/practice-hub" },
  { perm: PERMISSIONS.ASSIGNMENT_MANAGE, title: "Assignments", desc: "Manage student assignments, rubrics, and deadlines.", to: "/dashboard/tpo/practice-hub" },
  { perm: PERMISSIONS.EXAM_MANAGE, title: "Coding Library", desc: "Curate coding problems and test cases for assessments.", to: "/dashboard/tpo/coding-library" },
  { perm: PERMISSIONS.PRACTICE_TEST_MANAGE, title: "Mock Placements", desc: "Coordinate multi-stage mock placement campaigns.", to: "/dashboard/tpo/mock-placements" },
  { perm: PERMISSIONS.EXAM_EVALUATION_MANAGE, title: "Exam Evaluation", desc: "Review submissions and coordinate grading.", to: "/dashboard/evaluator/assignments" },
  { perm: PERMISSIONS.TRAINING_PROGRAM_MANAGE, title: "Training Programs", desc: "Design campus training tracks and curricula.", to: "/dashboard/training-manager" },
  { perm: PERMISSIONS.TRAINING_BATCH_MANAGE, title: "Training Batches", desc: "Manage assigned student batches and schedules.", to: "/dashboard/training-manager" },
  { perm: PERMISSIONS.ATTENDANCE_MANAGE, title: "Attendance", desc: "Track session attendance for assigned training batches.", to: "/dashboard/training-manager" },
  { perm: PERMISSIONS.TRAINING_ASSESSMENT_MANAGE, title: "Training Assessments", desc: "Conduct batch-level skill assessments.", to: "/dashboard/training-manager" },
  { perm: PERMISSIONS.CERTIFICATE_MANAGE, title: "Certificates", desc: "Issue and verify training completion certificates.", to: "/dashboard/training-manager" },
  { perm: PERMISSIONS.STUDENT_PERFORMANCE_VIEW, title: "Student Performance", desc: "Monitor section-wise accuracy and improvement trends.", to: "/dashboard/training-manager" },
];

export default function AcademicCoordinatorDashboard({ permissions: propPerms, scope: propScope }) {
  const outlet = useOutletContext() || {};
  const [overview, setOverview] = useState(null);

  const permissions = propPerms || overview?.permissions || outlet.permissions || [];
  const scope = propScope || overview?.scope || outlet.scope || {};
  const permSet = new Set(permissions);

  useEffect(() => {
    customFetch
      .get("/rbac/coordinator/overview")
      .then(({ data }) => setOverview(data))
      .catch(() => {});
  }, []);

  const visibleCards = MODULE_CARDS.filter((c) => permSet.has(c.perm));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="rounded-2xl border border-indigo-100 bg-white p-6 shadow-sm">
        <span className="inline-block rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
          Academic &amp; Training Coordinator
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Academic &amp; Training Portal</h1>
        <p className="mt-1 text-sm text-slate-500">
          Modules shown below reflect only the permissions explicitly assigned to your account.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
          <span className="rounded bg-slate-100 px-2.5 py-1">
            College Scope: {scope.collegeId || "Not assigned"}
          </span>
          <span className="rounded bg-slate-100 px-2.5 py-1">
            Departments: {Array.isArray(scope.departmentIds) ? scope.departmentIds.length : 0}
          </span>
          <span className="rounded bg-slate-100 px-2.5 py-1">
            Batches: {Array.isArray(scope.assignedBatches) ? scope.assignedBatches.length : 0}
          </span>
        </div>
      </div>

      {visibleCards.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
          No module permissions are currently assigned to your account. Contact your College Admin or TPO.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleCards.map((card) => (
            <Link
              key={card.perm}
              to={card.to}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md"
            >
              <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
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
