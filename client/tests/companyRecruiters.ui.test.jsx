import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CompanyRecruitersSection from "../src/common/components/CompanyRecruitersSection";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("react-toastify", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("S2-03 CompanyRecruitersSection UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders team recruiters, primary banner, confirmation modal, and opens invite modal for Company Admin", async () => {
    customFetch.get
      .mockResolvedValueOnce({
        data: {
          recruiters: [
            {
              _id: "rec1",
              recruiter_role: "COMPANY_ADMIN",
              permissions: ["MANAGE_RECRUITERS", "MANAGE_PRIMARY_RECRUITER", "CREATE_JOBS"],
              is_primary: true,
              status: "ACTIVE",
              user: { full_name: "Priya Rao", email: "priya@acme.com" },
            },
            {
              _id: "rec2",
              recruiter_role: "RECRUITER",
              permissions: ["CREATE_JOBS"],
              is_primary: false,
              status: "ACTIVE",
              user: { full_name: "Arjun Patel", email: "arjun@acme.com" },
            },
          ],
          pagination: { page: 1, limit: 10, total: 2, total_pages: 1 },
        },
      })
      .mockResolvedValueOnce({
        data: {
          has_primary: true,
          recruiter: {
            _id: "rec1",
            recruiter_role: "COMPANY_ADMIN",
            is_primary: true,
            user: { full_name: "Priya Rao", email: "priya@acme.com" },
          },
        },
      });

    render(<CompanyRecruitersSection companyId="comp1" companyName="Acme" role="Company" />);

    expect(await screen.findByText("Priya Rao")).toBeInTheDocument();
    expect(screen.getByText("Primary Recruiter")).toBeInTheDocument();
    expect(screen.getByText("Primary")).toBeInTheDocument();
    expect(screen.getByText("Invite Recruiter")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Set as Primary"));
    expect(await screen.findByText("Confirm Primary Recruiter")).toBeInTheDocument();

    customFetch.get.mockResolvedValueOnce({ data: { contacts: [] } });
    fireEvent.click(screen.getByText("Invite Recruiter"));
    expect(await screen.findByText("Invite Company Recruiter")).toBeInTheDocument();
  });

  it("enforces least-privilege UI and handles API errors gracefully", async () => {
    customFetch.get
      .mockRejectedValueOnce({
        response: { data: { msg: "Unauthorized recruiter request" } },
      })
      .mockResolvedValueOnce({ data: { recruiter: null } });

    render(
      <CompanyRecruitersSection
        companyId="comp1"
        role="Recruiter"
        recruiterRole="VIEWER"
        actorPermissions={["VIEW_COMPANY_RECRUITMENT"]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Unauthorized recruiter request")).toBeInTheDocument();
    });
    expect(screen.queryByText("Invite Recruiter")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Set as Primary")).not.toBeInTheDocument();
  });
});
