export function validateResumeSelection(selectedResumeId, resumes = []) {
  if (!selectedResumeId) {
    return { valid: false, error: "Resume is required to apply." };
  }
  const match = (resumes || []).find((r) => String(r.id) === String(selectedResumeId));
  if (!match) {
    return { valid: false, error: "Selected resume was not found." };
  }
  return { valid: true, selected: match };
}

export function buildApplicationPayload({ selectedResume, placementDriveId = null } = {}) {
  if (!selectedResume || !selectedResume.id) {
    throw new Error("Resume is required to apply.");
  }
  const payload = {
    resumeId: String(selectedResume.id),
    source_type: selectedResume.source_type || "RESUME_VERSION",
  };
  if (selectedResume.source_type === "RESUME_VERSION") {
    payload.resume_version_id = String(selectedResume.id);
  } else if (selectedResume.source_type === "DOCUMENT") {
    payload.document_id = String(selectedResume.id);
  }
  if (placementDriveId) {
    payload.placement_drive_id = String(placementDriveId);
  }
  return payload;
}

export function formatResumeUpdatedLabel(updatedAt) {
  if (!updatedAt) return "Recently updated";
  const ts = new Date(updatedAt).getTime();
  if (Number.isNaN(ts)) return "Recently updated";
  const diffDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "Updated today";
  if (diffDays === 1) return "Updated 1 day ago";
  if (diffDays < 30) return `Updated ${diffDays} days ago`;
  return `Updated ${new Date(ts).toLocaleDateString()}`;
}
