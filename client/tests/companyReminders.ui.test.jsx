import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CompanyRemindersSection from "../src/common/components/CompanyRemindersSection";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe("S2-06 CompanyRemindersSection UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders reminder items with accessible overdue badge and supports filtering", async () => {
    customFetch.get.mockResolvedValue({
      data: {
        items: [
          {
            id: "rem1",
            title: "Call HR regarding hiring timeline",
            description: "Confirm panel availability",
            status: "PENDING",
            is_overdue: true,
            due_at: "2026-01-01T10:00:00.000Z",
            timezone: "Asia/Kolkata",
            target_entity_type: "CONTACT",
            target_label: "Priya Sharma",
            notification_delivery_status: "DELIVERED",
            assigned_to_name: "Rohan Mehta",
          },
        ],
        pagination: { total: 1, page: 1, limit: 15, total_pages: 1 },
      },
    });

    render(
      <CompanyRemindersSection
        companyId="comp1"
        companyName="Acme Corp"
        canManage={true}
        canReassign={true}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Call HR regarding hiring timeline/i)).toBeTruthy();
    });

    expect(screen.getByLabelText("Overdue reminder")).toBeTruthy();

    fireEvent.click(screen.getByText("Overdue"));
    await waitFor(() => {
      expect(customFetch.get).toHaveBeenCalledWith(
        expect.stringContaining("status=OVERDUE"),
      );
    });
  });
});
