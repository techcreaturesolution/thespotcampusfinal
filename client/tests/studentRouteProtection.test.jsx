 import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import RoleGuard from "../src/common/components/RoleGuard.jsx";
import ProtectedRoute from "../src/common/components/ProtectedRoute.jsx";
import PermissionGuard from "../src/common/components/PermissionGuard.jsx";

function OutletShell({ ctx }) {
  return <Outlet context={ctx} />;
}

describe("Student Route Protection & Guard Regression Suite", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("Allows authenticated Student (via server context) to access student-only route", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/student/academic-profile"]}>
        <Routes>
          <Route element={<OutletShell ctx={{ role: "Student", loading: false, permissions: [] }} />}>
            <Route
              path="/dashboard/student/academic-profile"
              element={
                <RoleGuard allowedRoles={["Student"]}>
                  <div>Student Academic Profile Content</div>
                </RoleGuard>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText("Student Academic Profile Content")).toBeTruthy();
  });

  it("Blocks Recruiter, TPO, Evaluator, College, University, Faculty from student-only routes (-> /forbidden)", () => {
    const nonStudentRoles = [
      "Recruiter",
      "Recruiter / Company HR",
      "TPO",
      "TPO / Placement Officer",
      "Evaluator",
      "Evaluator & Mentor",
      "Faculty",
      "Academic & Training Coordinator",
      "College",
      "University",
    ];

    for (const role of nonStudentRoles) {
      const { unmount } = render(
        <MemoryRouter initialEntries={["/dashboard/student/preparation/assignments"]}>
          <Routes>
            <Route element={<OutletShell ctx={{ role, loading: false, permissions: [] }} />}>
              <Route
                path="/dashboard/student/preparation/assignments"
                element={
                  <RoleGuard allowedRoles={["Student"]}>
                    <div>Secret Student Assignments</div>
                  </RoleGuard>
                }
              />
            </Route>
            <Route path="/forbidden" element={<div>403 Forbidden</div>} />
          </Routes>
        </MemoryRouter>
      );
      expect(screen.getByText("403 Forbidden")).toBeTruthy();
      expect(screen.queryByText("Secret Student Assignments")).toBeNull();
      unmount();
    }
  });

  it("Never trusts stale localStorage role when server auth context is null/expired (-> /sign-in?redirect=...)", () => {
    localStorage.setItem("role", "Student");
    render(
      <MemoryRouter initialEntries={["/dashboard/student/resume-versions"]}>
        <Routes>
          <Route element={<OutletShell ctx={{ role: "", loading: false, permissions: [] }} />}>
            <Route
              path="/dashboard/student/resume-versions"
              element={
                <RoleGuard allowedRoles={["Student"]}>
                  <div>Student Resumes</div>
                </RoleGuard>
              }
            />
          </Route>
          <Route path="/sign-in" element={<div>Sign In Redirect</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText("Sign In Redirect")).toBeTruthy();
    expect(screen.queryByText("Student Resumes")).toBeNull();
  });

  it("Does not expose protected content while authentication is loading", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard/student/opening-list"]}>
        <Routes>
          <Route element={<OutletShell ctx={{ role: "Student", loading: true, permissions: [] }} />}>
            <Route
              path="/dashboard/student/opening-list"
              element={
                <ProtectedRoute>
                  <RoleGuard allowedRoles={["Student"]}>
                    <div>Protected Openings</div>
                  </RoleGuard>
                </ProtectedRoute>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    );
    expect(screen.queryByText("Protected Openings")).toBeNull();
  });

  it("PermissionGuard enforces required permissions and redirects to /forbidden when missing", () => {
    render(
      <MemoryRouter initialEntries={["/perm-test"]}>
        <Routes>
          <Route element={<OutletShell ctx={{ role: "Recruiter", loading: false, permissions: ["VIEW_CANDIDATES"] }} />}>
            <Route
              path="/perm-test"
              element={
                <PermissionGuard requiredPermissions={["CREATE_JOBS"]}>
                  <div>Create Job Form</div>
                </PermissionGuard>
              }
            />
          </Route>
          <Route path="/forbidden" element={<div>403 Forbidden</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText("403 Forbidden")).toBeTruthy();
    expect(screen.queryByText("Create Job Form")).toBeNull();
  });
});
