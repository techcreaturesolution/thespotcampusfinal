import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiAward, FiCheckCircle, FiDownload, FiSearch, FiShield } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const CertificateManagementPanel = ({ userRole = "TPO" }) => {
  const [subTab, setSubTab] = useState("eligibility");
  const [programs, setPrograms] = useState([]);
  const [batches, setBatches] = useState([]);
  const [selectedProgramId, setSelectedProgramId] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [templates, setTemplates] = useState([]);
  const [eligibilityData, setEligibilityData] = useState(null);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [reports, setReports] = useState(null);
  const [verifyInput, setVerifyInput] = useState("");
  const [verifyResult, setVerifyResult] = useState(null);

  const [tplForm, setTplForm] = useState({
    name: "",
    title: "Certificate of Completion",
    certificate_type: "COMPLETION",
    institution_name: "The Spot Campus",
    signatory_name: "Training & Placement Officer",
    signatory_designation: "Authorized Signatory",
    layout_orientation: "landscape",
  });

  const [ruleForm, setRuleForm] = useState({
    min_attendance_percentage: 75,
    require_mandatory_assignments: true,
    require_mandatory_assessments: true,
    min_assessment_score_percentage: 40,
    require_manual_approval: true,
  });

  const loadBase = async () => {
    try {
      const [pRes, tRes, rRes] = await Promise.all([
        customFetch.get("/training/programs").catch(() => ({ data: { programs: [] } })),
        customFetch.get("/certificates/templates").catch(() => ({ data: { templates: [] } })),
        customFetch.get("/certificates/reports").catch(() => ({ data: null })),
      ]);
      const progs = pRes.data?.programs || [];
      setPrograms(progs);
      setTemplates(tRes.data?.templates || []);
      setReports(rRes.data || null);
      if (!selectedProgramId && progs[0]?._id) {
        setSelectedProgramId(progs[0]._id);
      }
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    loadBase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedProgramId) {
      setBatches([]);
      return;
    }
    customFetch
      .get(`/training/programs/${selectedProgramId}/batches`)
      .then((res) => {
        const list = res.data?.batches || [];
        setBatches(list);
        if (list[0]?._id) setSelectedBatchId(list[0]._id);
      })
      .catch(() => setBatches([]));
  }, [selectedProgramId]);

  const loadEligibility = async (batchId = selectedBatchId) => {
    if (!batchId) return;
    try {
      const { data } = await customFetch.get(`/certificates/eligibility?training_batch_id=${batchId}`);
      setEligibilityData(data);
      setSelectedStudents([]);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load eligibility");
    }
  };

  useEffect(() => {
    if (selectedBatchId) loadEligibility(selectedBatchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBatchId]);

  const handleSaveRule = async (e) => {
    e.preventDefault();
    if (!selectedProgramId) return;
    try {
      await customFetch.put("/certificates/rules", {
        training_program_id: selectedProgramId,
        ...ruleForm,
        min_attendance_percentage: Number(ruleForm.min_attendance_percentage),
        min_assessment_score_percentage: Number(ruleForm.min_assessment_score_percentage),
      });
      toast.success("Certificate eligibility rules updated");
      await loadEligibility();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to save rules");
    }
  };

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/certificates/templates", tplForm);
      toast.success("Certificate template created");
      setTplForm((f) => ({ ...f, name: "" }));
      await loadBase();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create template");
    }
  };

  const handleBulkGenerate = async () => {
    if (selectedStudents.length === 0) {
      toast.error("Select at least one eligible student");
      return;
    }
    try {
      const { data } = await customFetch.post("/certificates/bulk-generate", {
        training_program_id: selectedProgramId,
        training_batch_id: selectedBatchId,
        student_ids: selectedStudents,
        certificate_template_id: templates[0]?._id || undefined,
      });
      toast.success(`Generated ${data.generated?.length || 0} certificates`);
      await loadEligibility();
      await loadBase();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Bulk generation failed");
    }
  };

  const handleCertAction = async (certId, action) => {
    try {
      let body = {};
      if (action === "revoke") {
        const reason = window.prompt("Enter mandatory revocation reason:");
        if (!reason) return;
        body = { reason };
      }
      await customFetch.post(`/certificates/${certId}/${action}`, body);
      toast.success(`Certificate ${action} completed`);
      await loadEligibility();
      await loadBase();
    } catch (err) {
      toast.error(err?.response?.data?.msg || `Failed to ${action}`);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!verifyInput.trim()) return;
    try {
      const { data } = await customFetch.get(`/certificates/verify/${encodeURIComponent(verifyInput.trim())}`);
      setVerifyResult(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Verification failed");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiAward className="text-indigo-600" /> Training Certificates ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Configure templates and eligibility rules, generate/issue/revoke certificates, and verify certificate IDs.
          </p>
        </div>
        <div className="flex gap-2">
          {["eligibility", "templates", "issued", "verify"].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize ${
                subTab === tab ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {subTab === "eligibility" && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select
              value={selectedProgramId}
              onChange={(e) => setSelectedProgramId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Select Training Program</option>
              {programs.map((p) => (
                <option key={p._id} value={p._id}>{p.title}</option>
              ))}
            </select>
            <select
              value={selectedBatchId}
              onChange={(e) => setSelectedBatchId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Select Training Batch</option>
              {batches.map((b) => (
                <option key={b._id} value={b._id}>{b.batch_name} ({b.batch_code})</option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSaveRule} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1">
              Min Attendance %:
              <input
                type="number"
                min={0}
                max={100}
                value={ruleForm.min_attendance_percentage}
                onChange={(e) => setRuleForm((r) => ({ ...r, min_attendance_percentage: e.target.value }))}
                className="w-16 px-2 py-1 rounded border border-slate-200 bg-white"
              />
            </label>
            <label className="flex items-center gap-1">
              Min Assessment %:
              <input
                type="number"
                min={0}
                max={100}
                value={ruleForm.min_assessment_score_percentage}
                onChange={(e) => setRuleForm((r) => ({ ...r, min_assessment_score_percentage: e.target.value }))}
                className="w-16 px-2 py-1 rounded border border-slate-200 bg-white"
              />
            </label>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={ruleForm.require_manual_approval}
                onChange={(e) => setRuleForm((r) => ({ ...r, require_manual_approval: e.target.checked }))}
              />
              Require Approval
            </label>
            <button type="submit" className="ml-auto px-3 py-1.5 rounded bg-slate-900 text-white font-semibold">
              Save Eligibility Rules
            </button>
          </form>

          {eligibilityData && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Enrolled</div>
                  <div className="text-xl font-bold">{eligibilityData.summary?.total_enrolled}</div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-emerald-700">Eligible</div>
                  <div className="text-xl font-bold text-emerald-800">{eligibilityData.summary?.eligible_count}</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-rose-700">Ineligible</div>
                  <div className="text-xl font-bold text-rose-800">{eligibilityData.summary?.ineligible_count}</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-amber-700">Pending Approval</div>
                  <div className="text-xl font-bold text-amber-800">{eligibilityData.summary?.pending_approval_count}</div>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                  <div className="text-indigo-700">Issued</div>
                  <div className="text-xl font-bold text-indigo-800">{eligibilityData.summary?.issued_count}</div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleBulkGenerate}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
                >
                  Bulk Generate ({selectedStudents.length} Selected)
                </button>
              </div>

              <div className="space-y-2">
                {(eligibilityData.students || []).map((st) => (
                  <div key={st.student_id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {st.eligible && !st.certificate && (
                        <input
                          type="checkbox"
                          checked={selectedStudents.includes(st.student_id)}
                          onChange={(e) =>
                            setSelectedStudents((prev) =>
                              e.target.checked ? [...prev, st.student_id] : prev.filter((id) => id !== st.student_id),
                            )
                          }
                        />
                      )}
                      <div>
                        <div className="font-bold text-slate-900">{st.student_name}</div>
                        <div className="text-slate-500">
                          Attendance: {st.metrics?.attendance_percentage ?? 0}% · Assignments:{" "}
                          {st.metrics?.assignments_completed}/{st.metrics?.assignments_required} · Assessment:{" "}
                          {st.metrics?.assessment_percentage ?? "—"}%
                        </div>
                        {!st.eligible && st.reasons?.length > 0 && (
                          <div className="text-rose-600">{st.reasons.join("; ")}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {st.certificate ? (
                        <>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                            {st.certificate.certificate_status} ({st.certificate.certificate_id})
                          </span>
                          {st.certificate.certificate_status === "PENDING_APPROVAL" && (
                            <button
                              type="button"
                              onClick={() => handleCertAction(st.certificate._id, "approve")}
                              className="px-2.5 py-1 rounded bg-amber-500 text-white font-semibold"
                            >
                              Approve
                            </button>
                          )}
                          {["GENERATED", "PENDING_APPROVAL"].includes(st.certificate.certificate_status) && (
                            <button
                              type="button"
                              onClick={() => handleCertAction(st.certificate._id, "issue")}
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                            >
                              Issue
                            </button>
                          )}
                          {st.certificate.certificate_status === "ISSUED" && (
                            <button
                              type="button"
                              onClick={() => handleCertAction(st.certificate._id, "revoke")}
                              className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold"
                            >
                              Revoke
                            </button>
                          )}
                        </>
                      ) : (
                        <span className={`px-2 py-0.5 rounded font-semibold ${st.eligible ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                          {st.eligibility_status}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {subTab === "templates" && (
        <div className="space-y-4 text-xs">
          <form onSubmit={handleCreateTemplate} className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Template Name"
              value={tplForm.name}
              onChange={(e) => setTplForm((f) => ({ ...f, name: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <input
              type="text"
              placeholder="Certificate Title"
              value={tplForm.title}
              onChange={(e) => setTplForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <select
              value={tplForm.certificate_type}
              onChange={(e) => setTplForm((f) => ({ ...f, certificate_type: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              <option value="COMPLETION">Completion</option>
              <option value="PARTICIPATION">Participation</option>
              <option value="EXCELLENCE">Excellence</option>
              <option value="SKILL_ACHIEVEMENT">Skill Achievement</option>
            </select>
            <input
              type="text"
              placeholder="Institution Name"
              value={tplForm.institution_name}
              onChange={(e) => setTplForm((f) => ({ ...f, institution_name: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <input
              type="text"
              placeholder="Signatory Name"
              value={tplForm.signatory_name}
              onChange={(e) => setTplForm((f) => ({ ...f, signatory_name: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <button type="submit" className="px-4 py-2 rounded bg-indigo-600 text-white font-bold">
              Create Template
            </button>
          </form>

          <div className="space-y-2">
            {templates.map((t) => (
              <div key={t._id} className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-900">{t.name}</div>
                  <div className="text-slate-500">{t.certificate_type} · {t.layout_orientation} · {t.signatory_name}</div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                  {t.is_active ? "Active" : "Inactive"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "issued" && (
        <div className="space-y-2 text-xs">
          {(reports?.certificates || []).map((c) => (
            <div key={c._id} className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-900">
                  {c.certificate_id} — {c.student_id?.student_name || c.metadata_snapshot?.student_name}
                </div>
                <div className="text-slate-500">
                  {c.training_program_id?.title} · Status: <b>{c.certificate_status}</b>
                </div>
              </div>
              <a
                href={`/api/certificates/${c._id}/download`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white font-semibold"
              >
                <FiDownload /> PDF
              </a>
            </div>
          ))}
        </div>
      )}

      {subTab === "verify" && (
        <div className="space-y-3 text-xs">
          <form onSubmit={handleVerify} className="flex gap-2">
            <input
              type="text"
              required
              placeholder="Enter Certificate ID (e.g. TSC-CERT-...)"
              value={verifyInput}
              onChange={(e) => setVerifyInput(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <button type="submit" className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-indigo-600 text-white font-bold">
              <FiSearch /> Verify
            </button>
          </form>
          {verifyResult && (
            <div className={`p-4 rounded-xl border ${verifyResult.valid ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
              <div className="font-bold flex items-center gap-1.5 text-sm">
                {verifyResult.valid ? <FiCheckCircle className="text-emerald-600" /> : <FiShield className="text-rose-600" />}
                Status: {verifyResult.status}
              </div>
              <div className="mt-1 text-slate-700">
                ID: {verifyResult.certificate_id}
                {verifyResult.student_name ? ` · Student: ${verifyResult.student_name}` : ""}
                {verifyResult.program_name ? ` · Program: ${verifyResult.program_name}` : ""}
                {verifyResult.revocation_reason ? ` · Reason: ${verifyResult.revocation_reason}` : ""}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CertificateManagementPanel;
