import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AiMcqGeneratorPanel from "../src/common/components/AiMcqGeneratorPanel";
import customFetch from "../src/utils/customFetch";

vi.mock("../src/utils/customFetch", () => ({
  default: {
    post: vi.fn(),
  },
}));

describe("AiMcqGeneratorPanel UI", () => {
  it("shows explicit failure banner with Retry and Manual fallback when AI generation fails (no mock questions)", async () => {
    customFetch.post.mockRejectedValueOnce({
      response: {
        data: {
          success: false,
          errorCode: "AI_TIMEOUT",
          userSafeMessage: "AI question generation timed out. Please retry or create questions manually.",
          requestId: "ai-mcq-1234",
          generatedQuestions: [],
        },
      },
    });

    const onManualFallback = vi.fn();
    render(<AiMcqGeneratorPanel jobId="job-1" onManualFallback={onManualFallback} />);

    fireEvent.click(screen.getByText("Generate with AI"));

    await waitFor(() => {
      expect(screen.getByText(/AI Generation Failed \(AI_TIMEOUT\)/)).toBeTruthy();
    });
    expect(screen.getByText(/Request ID: ai-mcq-1234/)).toBeTruthy();
    fireEvent.click(screen.getByText("Create Questions Manually"));
    expect(onManualFallback).toHaveBeenCalledTimes(1);
  });

  it("shows Draft Pending Human Review banner on successful generation", async () => {
    customFetch.post.mockResolvedValueOnce({
      data: {
        success: true,
        provider: "openai",
        generationStatus: "completed",
        requestId: "ai-mcq-9999",
        generatedQuestions: [{ questionText: "Sample Q", options: [{ optionText: "A", isCorrect: true }, { optionText: "B", isCorrect: false }] }],
      },
    });

    render(<AiMcqGeneratorPanel jobId="job-1" />);
    fireEvent.click(screen.getByText("Generate with AI"));

    await waitFor(() => {
      expect(screen.getByText(/Generated 1 Questions \(Draft — Pending Human Review\)/)).toBeTruthy();
    });
  });
});
