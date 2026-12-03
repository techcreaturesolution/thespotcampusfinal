export const DREAM_POLICY_JOB_SCOPES = [
  { value: "FULL_TIME_ONLY", label: "Full-Time Jobs Only" },
  { value: "INTERNSHIP_ONLY", label: "Internships Only" },
  { value: "ALL", label: "All Opportunities" },
];

export function validateDreamPolicyForm(form = {}) {
  if (!String(form.policy_name || "").trim() || String(form.policy_name || "").trim().length < 3) {
    return "Policy name must be at least 3 characters.";
  }
  if (form.effective_from && form.effective_to) {
    if (new Date(form.effective_to).getTime() < new Date(form.effective_from).getTime()) {
      return "Effective To date cannot precede Effective From date.";
    }
  }
  const threshold = Number(form.package_threshold_ctc ?? 0);
  if (form.package_threshold_enabled && (!Number.isFinite(threshold) || threshold <= 0)) {
    return "Package threshold CTC must be greater than 0 when package-based rule is enabled.";
  }
  const superThreshold = Number(form.super_dream_package_threshold_ctc ?? 0);
  if (
    form.super_dream_package_threshold_enabled &&
    (!Number.isFinite(superThreshold) || superThreshold <= 0)
  ) {
    return "Super Dream CTC threshold must be greater than 0 when enabled.";
  }
  return "";
}

export function describeDreamPolicy(policy = {}) {
  const r = policy.rules || {};
  const parts = [];
  parts.push(`Max ${r.max_dream_offers_accepted || 1} dream / ${r.max_super_dream_offers_accepted || 1} super dream`);
  if (r.allow_dream_after_normal_accept) {
    parts.push("Dream offer supersedes prior normal acceptance");
  }
  if (r.allow_super_dream_after_dream_accept) {
    parts.push("Super Dream supersedes Dream acceptance");
  }
  if (r.block_lower_priority_after_dream_accept) {
    parts.push("Blocks lower-priority offers after Dream/Super Dream acceptance");
  }
  if (r.package_threshold_enabled) {
    parts.push(`Dream CTC >= ${Number(r.package_threshold_ctc || 0).toLocaleString("en-IN")}`);
  }
  if (r.super_dream_package_threshold_enabled) {
    parts.push(
      `Super Dream CTC >= ${Number(r.super_dream_package_threshold_ctc || 0).toLocaleString("en-IN")}`,
    );
  }
  return parts.join(" • ");
}
