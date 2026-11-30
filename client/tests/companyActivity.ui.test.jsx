import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CompanyActivityTimeline from "../src/common/components/CompanyActivityTimeline";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn(),
  },
}));

describe("S2-05 CompanyActivityTimeline UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders chronological activity cards and load-more cursor pagination", async () => {
    customFetch.get
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: "act1",
              event_category: "PRIMARY_RECRUITER",
              event_type: "PRIMARY_RECRUITER_ASSIGNED",
              title: "Primary recruiter assigned",
              actor: { id: "u1", role: "Company", name: "Acme Corp" },
              target: { entity_type: "CompanyRecruiter", entity_id: "rec1" },
              metadata: { changed_fields: ["is_primary"], current: { reason: "Campus lead" } },
              event_timestamp: "2026-01-10T10:00:00.000Z",
            },
          ],
          pagination: { limit: 20, total: 2, hasNextPage: true, nextCursor: "cursor_page_2" },
        },
      })
      .mockResolvedValueOnce({
        data: {
          items: [
            {
              id: "act2",
              event_category: "COMPANY",
              event_type: "CREATE_COMPANY_MASTER",
              title: "Company profile created",
              actor: { id: "a1", role: "Admin", name: "Platform Admin" },
              target: { entity_type: "Company", entity_id: "comp1" },
              metadata: { current: { company_name: "Acme Corp" } },
              event_timestamp: "2026-01-01T10:00:00.000Z",
            },
          ],
          pagination: { limit: 20, total: 2, hasNextPage: false, nextCursor: null },
        },
      });

    render(<CompanyActivityTimeline companyId="comp1" companyName="Acme Corp" />);

    expect(await screen.findByText("Primary recruiter assigned")).toBeInTheDocument();
    expect(screen.getByText("Load Older Activity")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Load Older Activity"));
    expect(await screen.findByText("Company profile created")).toBeInTheDocument();
  });

  it("renders empty and error states gracefully", async () => {
    customFetch.get.mockResolvedValueOnce({
      data: { items: [], pagination: { limit: 20, total: 0, hasNextPage: false, nextCursor: null } },
    });

    const { rerender } = render(<CompanyActivityTimeline companyId="comp2" />);
    expect(await screen.findByText("No company activity recorded yet")).toBeInTheDocument();

    customFetch.get.mockRejectedValueOnce({
      response: { data: { msg: "Cross-company timeline access denied" } },
    });
    rerender(<CompanyActivityTimeline companyId="comp3" />);

    await waitFor(() => {
      expect(screen.getByText("Cross-company timeline access denied")).toBeInTheDocument();
    });
  });
});
