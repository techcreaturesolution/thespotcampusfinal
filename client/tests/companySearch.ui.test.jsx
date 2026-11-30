import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ManageCompany from "../src/admin/pages/ManageCompany";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
  },
}));

describe("S2-09 ManageCompany Search & Filtering UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders search, facets, filter panel, active chips, and handles empty results clearly", async () => {
    customFetch.get.mockResolvedValue({
      data: {
        companies: [],
        facets: { lifecycle_counts: { Active: 4, Inactive: 1, Suspended: 0, Archived: 2 } },
        pagination: { page: 1, limit: 10, total: 0, total_pages: 1 },
      },
    });

    render(<ManageCompany />);

    await waitFor(() => {
      expect(screen.getByText(/No matching companies found/i)).toBeTruthy();
    });

    expect(screen.getByText(/Active \(4\)/)).toBeTruthy();
    fireEvent.click(screen.getByText("More Filters"));
    expect(screen.getByLabelText("Filter by recruiter presence")).toBeTruthy();
    expect(screen.getByLabelText("Filter by hiring history")).toBeTruthy();
  });
});
