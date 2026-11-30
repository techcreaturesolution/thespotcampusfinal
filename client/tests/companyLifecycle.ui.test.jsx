import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CompanyLifecycleModal from "../src/common/components/CompanyLifecycleModal";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe("S2-08 CompanyLifecycleModal UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders current state, server-authorized transition buttons, and confirmation dialog with reason", async () => {
    customFetch.get.mockImplementation((url) => {
      if (url.includes("/lifecycle/history")) {
        return Promise.resolve({
          data: {
            items: [
              {
                id: "t1",
                previous_state: "Inactive",
                new_state: "Active",
                reason: "Initial approval",
                actor_role: "Admin",
                timestamp: "2026-06-01T10:00:00.000Z",
              },
            ],
          },
        });
      }
      return Promise.resolve({
        data: {
          lifecycle: {
            company_id: "comp1",
            company_name: "Acme Robotics",
            lifecycle_status: "Active",
            lifecycle_version: 2,
            company_verified: "Approved",
          },
          available_actions: [
            { action: "SUSPEND", label: "Suspend", target_state: "Suspended", requires_reason: true },
          ],
          downstream_impact: {
            contacts_count: 3,
            active_recruiters_count: 2,
            pending_reminders_count: 1,
            hiring_history_count: 4,
            open_jobs_count: 1,
          },
        },
      });
    });

    customFetch.post.mockResolvedValue({
      data: { changed: true, company: { lifecycle_status: "Suspended" } },
    });

    render(
      <CompanyLifecycleModal
        companyId="comp1"
        companyName="Acme Robotics"
        onClose={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Current State: Active/)).toBeTruthy();
    });

    fireEvent.click(screen.getByText("Suspend"));
    fireEvent.change(screen.getByPlaceholderText(/Document reason for audit history/), {
      target: { value: "Compliance check requested" },
    });
    fireEvent.click(screen.getByText("Confirm Suspend"));

    await waitFor(() => {
      expect(customFetch.post).toHaveBeenCalledWith(
        "/companies/comp1/lifecycle/suspend",
        expect.objectContaining({
          reason: "Compliance check requested",
          expected_version: 2,
        }),
      );
    });
  });
});
