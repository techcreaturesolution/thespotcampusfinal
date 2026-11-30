import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();
const mockDelete = vi.fn();

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: (...args) => mockGet(...args),
    post: (...args) => mockPost(...args),
    patch: (...args) => mockPatch(...args),
    delete: (...args) => mockDelete(...args),
  },
}));

import ManageCompany from "../src/admin/pages/ManageCompany.jsx";

describe("S2-01 ManageCompany UI Regression & Interaction Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Company Master list, search/filters, and opens Create modal", async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        companies: [
          {
            _id: "c1",
            company_name: "Nova Tech Labs",
            company_email: "hr@novatech.io",
            company_type: "Startup",
            industry: "AI/ML",
            official_domain: "novatech.io",
            city: "Pune",
            country: "India",
            lifecycle_status: "Active",
            company_verified: "Approved",
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
      },
    });

    render(
      <MemoryRouter>
        <ManageCompany />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Nova Tech Labs")).toBeTruthy();
    });

    expect(screen.getByText("Company Master")).toBeTruthy();
    fireEvent.click(screen.getByText("Add Company"));
    expect(screen.getByText("Add Canonical Company")).toBeTruthy();
  });

  it("renders empty state safely when no companies match", async () => {
    mockGet.mockResolvedValueOnce({
      data: { companies: [], pagination: { page: 1, limit: 10, total: 0, total_pages: 1 } },
    });

    render(
      <MemoryRouter>
        <ManageCompany />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("No matching companies found")).toBeTruthy();
    });
  });
});
