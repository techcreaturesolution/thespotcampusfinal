import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import CompanyHiringHistorySection from "../src/common/components/CompanyHiringHistorySection";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe("S2-07 CompanyHiringHistorySection UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("displays year-grouped hiring history separately from live open jobs and hides Correct button without permission", async () => {
    customFetch.get.mockImplementation((url) => {
      if (url.includes("/hiring-history/summary")) {
        return Promise.resolve({
          data: {
            historical_summary: {
              metrics_source: "HISTORICAL_SNAPSHOT",
              total_cycles: 1,
              total_selected: 6,
              total_offered: 6,
              total_joined: 5,
              total_openings: 8,
              hiring_success_rate: 83,
            },
            current_open_hiring: {
              metrics_source: "LIVE_CURRENT_OPENINGS",
              open_jobs_count: 1,
              active_jobs: [{ id: "j_live", job_title: "Live Cloud Intern", openings: 3 }],
            },
          },
        });
      }
      if (url.includes("/hiring-history")) {
        return Promise.resolve({
          data: {
            items: [
              {
                id: "h1",
                hiring_year: 2025,
                hiring_date: "2025-12-01T00:00:00.000Z",
                hiring_cycle: "Fall 2025",
                outcome: "COMPLETED",
                role_snapshot: { role_title: "Software Engineer", job_type: "Full-Time" },
                historical_recruiter: { name: "Recruiter A" },
                historical_contact: { name: "HR Lead" },
                metrics: { openings_count: 8, applications_count: 60, selected_count: 6, joined_count: 5 },
                revision: 1,
              },
            ],
            pagination: { total: 1, hasNextPage: false, nextCursor: null },
          },
        });
      }
      return Promise.resolve({ data: { items: [] } });
    });

    render(
      <CompanyHiringHistorySection
        companyId="comp1"
        companyName="Acme Robotics"
        canManage={false}
        canCorrect={false}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Software Engineer")).toBeTruthy();
    });

    expect(screen.getByText("2025")).toBeTruthy();
    expect(screen.getByText(/Recruiter A/)).toBeTruthy();
    expect(screen.getByText(/Live Cloud Intern/)).toBeTruthy();
    expect(screen.queryByText("Correct")).toBeNull();
  });
});
