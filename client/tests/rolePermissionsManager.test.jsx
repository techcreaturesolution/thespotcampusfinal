import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import RolePermissionsManager from "../src/admin/pages/RolePermissionsManager.jsx";
import AcceptRbacInvite from "../src/common/pages/AcceptRbacInvite.jsx";
import customFetch from "../src/utils/customFetch.js";

vi.mock("../src/utils/customFetch.js", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function OutletShell({ ctx }) {
  return <Outlet context={ctx} />;
}

describe("RolePermissionsManager & AcceptRbacInvite UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Provision New User modal with only creator-authorized target roles for TPO", async () => {
    customFetch.get.mockImplementation((url) => {
      if (url === "/rbac/registry") {
        return Promise.resolve({
          data: {
            canonicalRoles: [
              "Super Admin",
              "University Admin",
              "College Admin",
              "TPO / Placement Officer",
              "Department Placement Coordinator",
              "Academic & Training Coordinator",
              "Evaluator & Mentor",
            ],
            allowedTargetRoles: [
              "Department Placement Coordinator",
              "Academic & Training Coordinator",
              "Evaluator & Mentor",
            ],
            rolePermissionCatalog: {
              "Department Placement Coordinator": ["DEPARTMENT_STUDENT_VIEW", "RBAC_MANAGE"],
              "Evaluator & Mentor": ["ASSIGNED_EXAM_EVALUATE"],
            },
          },
        });
      }
      if (url === "/rbac/scope-options") {
        return Promise.resolve({
          data: {
            universities: [{ _id: "u1", university_name: "GTU" }],
            colleges: [{ _id: "c1", college_name: "SSIT", college_university_id: "u1" }],
            branches: [{ _id: "b1", branch_name: "Computer", college_id: "c1" }],
            batches: ["2022-2026"],
            exams: [],
            interviews: [],
            students: [],
          },
        });
      }
      if (url.startsWith("/rbac/users")) {
        return Promise.resolve({
          data: {
            users: [
              {
                _id: "usr1",
                full_name: "Dr. Patel",
                email: "patel@ssit.edu",
                canonical_role: "Evaluator & Mentor",
                status: "Active",
                permissions: ["ASSIGNED_EXAM_EVALUATE"],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter initialEntries={["/dashboard/admin/role-permissions"]}>
        <Routes>
          <Route
            element={<OutletShell ctx={{ role: "TPO", canonicalRole: "TPO / Placement Officer", loading: false }} />}
          >
            <Route path="/dashboard/admin/role-permissions" element={<RolePermissionsManager />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Dr. Patel")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("+ Provision New User"));

    await waitFor(() => {
      expect(screen.getByText("Provision New Institutional User")).toBeTruthy();
    });

    // Only TPO-authorized target roles should appear in the modal select
    const roleOptions = screen.getAllByRole("option").map((o) => o.textContent);
    expect(roleOptions).toContain("Department Placement Coordinator");
    expect(roleOptions).toContain("Evaluator & Mentor");
    // RBAC_MANAGE must be hidden for non-SuperAdmin in permissions list
    expect(screen.queryByText("RBAC_MANAGE")).toBeNull();
  });

  it("submits AcceptRbacInvite password setup to /rbac/invitations/:token/accept", async () => {
    customFetch.post.mockResolvedValue({
      data: { msg: "Account activated successfully. You may now sign in." },
    });

    render(
      <MemoryRouter initialEntries={["/accept-rbac-invite/raw-token-123"]}>
        <Routes>
          <Route path="/accept-rbac-invite/:token" element={<AcceptRbacInvite />} />
        </Routes>
      </MemoryRouter>,
    );

    const pwdInput = screen.getByPlaceholderText(/Min 8 chars/i);
    const confirmInput = screen.getByPlaceholderText(/Re-enter password/i);
    fireEvent.change(pwdInput, { target: { value: "StrongPass!2026" } });
    fireEvent.change(confirmInput, { target: { value: "StrongPass!2026" } });
    fireEvent.click(screen.getByText("Activate Account"));

    await waitFor(() => {
      expect(customFetch.post).toHaveBeenCalledWith("/rbac/invitations/raw-token-123/accept", {
        password: "StrongPass!2026",
        confirm_password: "StrongPass!2026",
      });
    });
  });
});
