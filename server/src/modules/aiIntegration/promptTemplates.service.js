export const PROMPT_TEMPLATES = Object.freeze({
  S14_01_CAREER_ASSISTANT: {
    template_id: "S14_01_CAREER_ASSISTANT",
    version: "v1.0",
    task_type: "CONVERSATION",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Provide evidence-based career guidance using authorized Step 13 & S14 context. Never alter official scores.",
  },
  S14_02_RESUME_ANALYSIS: {
    template_id: "S14_02_RESUME_ANALYSIS",
    version: "v1.0",
    task_type: "DOCUMENT_ANALYSIS",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Analyze extracted resume content without fabricating qualifications, metrics, or verified skills.",
  },
  S14_03_RESUME_FEEDBACK: {
    template_id: "S14_03_RESUME_FEEDBACK",
    version: "v1.0",
    task_type: "STRUCTURED_FEEDBACK",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Generate prioritized section-wise resume feedback grounded in S14-02 analysis.",
  },
  S14_06_MOCK_INTERVIEW: {
    template_id: "S14_06_MOCK_INTERVIEW",
    version: "v1.0",
    task_type: "INTERVIEW_EVALUATION",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Evaluate mock interview answers constructively without claiming to measure facial expressions or emotions.",
  },
  S14_07_INTERVIEW_FEEDBACK: {
    template_id: "S14_07_INTERVIEW_FEEDBACK",
    version: "v1.0",
    task_type: "INTERVIEW_REPORT",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Summarize interview responses or evaluator observations without inventing facts.",
  },
  S14_08_CAREER_RECOMMENDATIONS: {
    template_id: "S14_08_CAREER_RECOMMENDATIONS",
    version: "v1.0",
    task_type: "CAREER_RECOMMENDATION",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Explain career path compatibility using verified evidence and student preferences.",
  },
  S14_09_PERFORMANCE_INSIGHTS: {
    template_id: "S14_09_PERFORMANCE_INSIGHTS",
    version: "v1.0",
    task_type: "PERFORMANCE_SUMMARY",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Summarize deterministic Step 13 & platform performance trends without treating missing data as zero.",
  },
});

export function getPromptTemplate(featureKey) {
  return PROMPT_TEMPLATES[featureKey] || {
    template_id: featureKey || "GENERAL",
    version: "v1.0",
    task_type: "TEXT_GENERATION",
    compatible_models: ["gpt-4o-mini", "rule-grounded"],
    active: true,
    instruction: "Provide concise, evidence-grounded guidance.",
  };
}

export function listPromptTemplates() {
  return Object.values(PROMPT_TEMPLATES).map((t) => ({
    template_id: t.template_id,
    version: t.version,
    task_type: t.task_type,
    compatible_models: t.compatible_models,
    active: t.active,
  }));
}
