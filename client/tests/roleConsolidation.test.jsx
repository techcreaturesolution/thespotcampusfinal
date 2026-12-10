import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  PERMISSIONS,
  hasAllowedRole,
  hasAnyPermission,
  hasRequiredPermissions,
  normalizeRole,
} from "../src/common/utils/roleUtils";
import AcademicCoordinatorDashboard from "../src/common/pages/AcademicCoordinatorDashboard";
import EvaluatorMentorDashboard from "../src/common/pages/EvaluatorMentorDashboard";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

describe("Canonical Role & Permission Frontend Utilities", () => {
  it("normalizes legacy and merged roles accurately", () => {
    expect(normalizeRole("Admin")).toBe("Super Admin");
    expect(normalizeRole("Exam Coordinator")).toBe("Academic & Training Coordinator");
    expect(normalizeRole("Faculty")).toBe("Academic & Training Coordinator");
    expect(normalizeRole("Trainer")).toBe("Academic & Training Coordinator");
    expect(normalizeRole("Evaluator")).toBe("Evaluator & Mentor");
    expect(normalizeRole("Mentor")).toBe("Evaluator & Mentor");
    expect(hasAllowedRole("Evaluator & Mentor", ["Evaluator"])).toBe(true);
    expect(hasAllowedRole("Academic & Training Coordinator", ["Faculty"])).toBe(true);
  });

  it("validates required and any permissions", () => {
    expect(hasRequiredPermissions([PERMISSIONS.EXAM_MANAGE], [PERMISSIONS.EXAM_MANAGE])).toBe(true);
    expect(hasRequiredPermissions([PERMISSIONS.EXAM_MANAGE], [PERMISSIONS.TRAINING_PROGRAM_MANAGE])).toBe(false);
    expect(hasAnyPermission([PERMISSIONS.ASSIGNED_STUDENT_MENTOR], [PERMISSIONS.ASSIGNED_EXAM_EVALUATE, PERMISSIONS.ASSIGNED_STUDENT_MENTOR])).toBe(true);
  });
});

describe("Permission-Based Merged Role Dashboards", () => {
  it("AcademicCoordinatorDashboard renders ONLY granted modules", () => {
    render(
      <MemoryRouter>
        <AcademicCoordinatorDashboard
          permissions={[PERMISSIONS.EXAM_MANAGE, PERMISSIONS.QUESTION_BANK_MANAGE]}
          scope={{ collegeId: "col-1", departmentIds: ["d-1"], assignedBatches: [] }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Exam Management")).toBeTruthy();
    expect(screen.getByText("Question Bank")).toBeTruthy();
    expect(screen.queryByText("Training Programs")).toBeNull();
    expect(screen.queryByText("Certificates")).toBeNull();
  });

  it("EvaluatorMentorDashboard renders ONLY granted evaluation/mentoring modules", () => {
    render(
      <MemoryRouter>
        <EvaluatorMentorDashboard
          permissions={[PERMISSIONS.ASSIGNED_EXAM_EVALUATE]}
          scope={{ assignedExamIds: ["e-1"], assignedInterviewIds: [], assignedStudentIds: [] }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Assigned Exam Evaluation")).toBeTruthy();
    expect(screen.queryByText("Assigned Student Mentoring")).toBeNull();
    expect(screen.queryByText("Improvement Plans")).toBeNull();
  });
});
