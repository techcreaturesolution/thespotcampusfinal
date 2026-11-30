import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CompanyContactsSection from "../src/common/components/CompanyContactsSection";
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

describe("S2-02 CompanyContactsSection UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders primary badge and contact list when API succeeds", async () => {
    customFetch.get.mockResolvedValueOnce({
      data: {
        contacts: [
          {
            _id: "c1",
            display_name: "Ananya Rao",
            contact_type: "HR",
            is_primary: true,
            email: "ananya@acme.com",
            phone: "+91 98111 22334",
            status: "Active",
            preferred_communication_method: "Email",
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
      },
    });

    render(<CompanyContactsSection companyId="comp1" companyName="Acme" role="Company" />);

    expect(await screen.findByText("Ananya Rao")).toBeInTheDocument();
    expect(screen.getByText("Primary")).toBeInTheDocument();
    expect(screen.getByText("Add Contact")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Add Contact"));
    expect(await screen.findByText("Add Company Contact")).toBeInTheDocument();
  });

  it("shows empty and error states gracefully", async () => {
    customFetch.get.mockRejectedValueOnce({
      response: { data: { msg: "Unauthorized contact request" } },
    });

    render(<CompanyContactsSection companyId="comp2" role="College" />);

    await waitFor(() => {
      expect(screen.getByText("Unauthorized contact request")).toBeInTheDocument();
    });
    expect(screen.queryByText("Add Contact")).not.toBeInTheDocument();
  });
});
