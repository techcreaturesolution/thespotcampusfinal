import React, { useEffect, useState } from "react";
import { FiFileText, FiX } from "react-icons/fi";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";

const JobResumeConfigModal = ({ isOpen, onClose, job }) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resumeVersions, setResumeVersions] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [configState, setConfigState] = useState(null);
  const [selectedValue, setSelectedValue] = useState("");

  useEffect(() => {
    if (!isOpen || !job?._id) return;
    let active = true;
    setLoading(true);
    Promise.all([
      customFetch.get(`/resume-versions/job-config/${job._id}`).catch(() => ({ data: null })),
      customFetch.get("/resume-versions").catch(() => ({ data: { versions: [] } })),
      customFetch.get("/documents?document_type=RESUME").catch(() => ({ data: { documents: [] } })),
    ])
      .then(([cfgRes, rvRes, docRes]) => {
        if (!active) return;
        const cfg = cfgRes.data;
        setConfigState(cfg);
        setResumeVersions(rvRes.data?.versions || rvRes.data?.resumeVersions || []);
        setDocuments(docRes.data?.documents || []);
        if (cfg?.jobSpecificConfig?.config_status === "ACTIVE") {
          const jsc = cfg.jobSpecificConfig;
          if (jsc.source_type === "RESUME_VERSION" && jsc.resume_version_id) {
            setSelectedValue(`RESUME_VERSION:${jsc.resume_version_id}`);
          } else if (jsc.source_type === "DOCUMENT" && jsc.document_id) {
            setSelectedValue(`DOCUMENT:${jsc.document_id}`);
          }
        } else {
          setSelectedValue("");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, job?._id]);

  if (!isOpen || !job) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      if (!selectedValue) {
        if (configState?.jobSpecificConfig) {
          await customFetch.delete(`/resume-versions/job-config/${job._id}`);
          toast.success("Cleared job-specific selection; default resume will be used.");
        }
        onClose();
        return;
      }
      const [source_type, targetId] = selectedValue.split(":");
      await customFetch.put(`/resume-versions/job-config/${job._id}`, {
        source_type,
        ...(source_type === "RESUME_VERSION"
          ? { resume_version_id: targetId }
          : { document_id: targetId }),
      });
      toast.success("Resume configured for this opportunity!");
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.response?.data?.msg || "Failed to save resume configuration");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FiFileText className="w-4 h-4 text-[#3730a3]" />
              Resume for {job.job_title}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Choose a specific resume version or uploaded resume document for this opportunity.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700">
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {loading ? (
            <p className="text-xs text-slate-500">Loading your resumes...</p>
          ) : (
            <>
              {configState?.hasApplied && configState?.submittedApplicationResume && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <strong>Submitted Application Resume:</strong>{" "}
                  {configState.submittedApplicationResume.title} (
                  {configState.submittedApplicationResume.source_type})
                </div>
              )}

              {configState?.jobSpecificConfig?.config_status === "INVALIDATED" && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Your previously configured resume is no longer valid. Please select another resume.
                </div>
              )}

              <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                <strong>Default Resume:</strong>{" "}
                {configState?.defaultResume?.name || "None set (will use compiled profile CV if available)"}
              </div>

              {!configState?.hasApplied && (
                <div>
                  <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5">
                    Configured Resume for This Job
                  </label>
                  <select
                    value={selectedValue}
                    onChange={(e) => setSelectedValue(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 bg-white"
                  >
                    <option value="">Use Default Resume</option>
                    {resumeVersions.map((rv) => (
                      <option key={rv._id} value={`RESUME_VERSION:${rv._id}`}>
                        [Version] {rv.name} {rv.target_role ? `(${rv.target_role})` : ""}
                      </option>
                    ))}
                    {documents.map((doc) => (
                      <option key={doc._id} value={`DOCUMENT:${doc._id}`}>
                        [Uploaded] {doc.title || doc.original_filename}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/40 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 bg-white"
          >
            Close
          </button>
          {!configState?.hasApplied && (
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Configuration"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default JobResumeConfigModal;
