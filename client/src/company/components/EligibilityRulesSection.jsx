import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiPlus, FiTrash2, FiShield } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import {
  buildCgpaRulePayload,
  CGPA_OPERATORS,
  validateCgpaConditionInput,
} from "../../utils/cgpaEligibility";
import {
  buildPercentageRulePayload,
  PERCENTAGE_OPERATORS,
  validatePercentageConditionInput,
} from "../../utils/percentageEligibility";
import {
  ACTIVE_BACKLOG_OPERATORS,
  buildActiveBacklogRulePayload,
  validateActiveBacklogInput,
} from "../../utils/backlogEligibility";
import {
  buildHistoricalBacklogRulePayload,
  HISTORICAL_BACKLOG_OPERATORS,
  validateHistoricalBacklogInput,
} from "../../utils/historicalBacklogEligibility";
import {
  buildDepartmentRulePayload,
  DEPARTMENT_OPERATORS,
  validateDepartmentConditionInput,
} from "../../utils/departmentEligibility";
import {
  buildCourseRulePayload,
  COURSE_OPERATORS,
  validateCourseConditionInput,
} from "../../utils/courseEligibility";
import {
  BATCH_OPERATORS,
  buildBatchRulePayload,
  STANDARD_BATCH_OPTIONS,
  validateBatchConditionInput,
} from "../../utils/batchEligibility";
import {
  buildSkillsRulePayload,
  SKILLS_OPERATORS,
  validateSkillsConditionInput,
} from "../../utils/skillsEligibility";
import {
  buildCertificationRulePayload,
  CERTIFICATION_OPERATORS,
  validateCertificationConditionInput,
} from "../../utils/certificationEligibility";
import {
  addChildGroup,
  addRuleToGroup,
  collectGroupOptions,
  createEmptyGroup,
  formatRuleSummary,
  MAX_RULE_GROUP_DEPTH,
  removeChildGroup,
  removeRuleFromGroup,
  updateGroupLogic,
  validateRuleTreeClient,
} from "../../utils/ruleBuilder";

const EligibilityRulesSection = ({ jobId }) => {
  const [ruleSet, setRuleSet] = useState(null);
  const [draftRootGroup, setDraftRootGroup] = useState(() => createEmptyGroup("AND", "root"));
  const [targetGroupId, setTargetGroupId] = useState("root");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [conditionType, setConditionType] = useState("CGPA");
  const [operator, setOperator] = useState("GTE");
  const [value, setValue] = useState("");
  const [secondaryValue, setSecondaryValue] = useState("");
  const [departments, setDepartments] = useState([]);
  const [selectedDeptIds, setSelectedDeptIds] = useState([]);
  const [courses, setCourses] = useState([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState([]);
  const [selectedBatches, setSelectedBatches] = useState([]);
  const [skillsList, setSkillsList] = useState([]);
  const [skillQuery, setSkillQuery] = useState("");
  const [selectedSkillIds, setSelectedSkillIds] = useState([]);
  const [certTitleInput, setCertTitleInput] = useState("");
  const [certIssuerInput, setCertIssuerInput] = useState("");
  const [certEntries, setCertEntries] = useState([]);

  const isPercentage = conditionType === "PERCENTAGE";
  const isBacklog = conditionType === "ACTIVE_BACKLOGS";
  const isHistoricalBacklog = conditionType === "HISTORICAL_BACKLOGS";
  const isDepartment = conditionType === "DEPARTMENT";
  const isCourse = conditionType === "COURSE";
  const isBatch = conditionType === "BATCH";
  const isSkills = conditionType === "SKILLS";
  const isCertification = conditionType === "CERTIFICATION";
  const isAnyBacklog = isBacklog || isHistoricalBacklog;
  const operators = isCertification
    ? CERTIFICATION_OPERATORS
    : isSkills
      ? SKILLS_OPERATORS
      : isBatch
        ? BATCH_OPERATORS
        : isCourse
          ? COURSE_OPERATORS
          : isDepartment
            ? DEPARTMENT_OPERATORS
            : isHistoricalBacklog
              ? HISTORICAL_BACKLOG_OPERATORS
              : isBacklog
                ? ACTIVE_BACKLOG_OPERATORS
                : isPercentage
                  ? PERCENTAGE_OPERATORS
                  : CGPA_OPERATORS;

  const fetchRules = async () => {
    if (!jobId) return;
    setLoading(true);
    try {
      const { data } = await customFetch.get(`/jobs/${jobId}/eligibility-rules`);
      setRuleSet(data?.ruleSet || null);
      const loadedRoot = data?.ruleSet?.rootGroup || createEmptyGroup("AND", "root");
      setDraftRootGroup(loadedRoot);
      setTargetGroupId(loadedRoot.group_id || "root");
    } catch {
      // Optional section; keep silent if rules cannot be loaded
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRules();
    customFetch
      .get("/branch")
      .then(({ data }) => {
        const list = Array.isArray(data?.branches) ? data.branches : Array.isArray(data) ? data : [];
        setDepartments(list);
      })
      .catch(() => {
        setDepartments([]);
      });
    customFetch
      .get("/degree")
      .then(({ data }) => {
        const list = Array.isArray(data?.degrees) ? data.degrees : Array.isArray(data) ? data : [];
        setCourses(list);
      })
      .catch(() => {
        setCourses([]);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  useEffect(() => {
    if (!isSkills) return;
    const params = new URLSearchParams({ limit: "30" });
    if (skillQuery.trim()) params.set("q", skillQuery.trim());
    customFetch
      .get(`/skills/master?${params.toString()}`)
      .then(({ data }) => {
        const list = Array.isArray(data?.skills) ? data.skills : Array.isArray(data) ? data : [];
        setSkillsList(list);
      })
      .catch(() => {
        setSkillsList([]);
      });
  }, [isSkills, skillQuery]);

  const skillNameMap = skillsList.reduce((acc, s) => {
    if (s?._id) acc[String(s._id)] = s.name || s.skill_name || String(s._id);
    return acc;
  }, {});

  const departmentNameMap = departments.reduce((acc, d) => {
    if (d?._id) acc[String(d._id)] = d.branch_name || d.department_name || String(d._id);
    return acc;
  }, {});

  const courseNameMap = courses.reduce((acc, c) => {
    if (c?._id) acc[String(c._id)] = c.degree_name || c.course_name || String(c._id);
    return acc;
  }, {});

  const handleToggleDepartment = (deptId) => {
    if (operator === "EQ" || operator === "NEQ") {
      setSelectedDeptIds([deptId]);
      return;
    }
    setSelectedDeptIds((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId],
    );
  };

  const handleToggleCourse = (courseId) => {
    if (operator === "EQ" || operator === "NEQ") {
      setSelectedCourseIds([courseId]);
      return;
    }
    setSelectedCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId],
    );
  };

  const handleToggleBatch = (batchVal) => {
    if (operator === "EQ" || operator === "NEQ") {
      setSelectedBatches([batchVal]);
      return;
    }
    setSelectedBatches((prev) =>
      prev.includes(batchVal) ? prev.filter((b) => b !== batchVal) : [...prev, batchVal],
    );
  };

  const handleToggleSkill = (skillId) => {
    setSelectedSkillIds((prev) =>
      prev.includes(skillId) ? prev.filter((id) => id !== skillId) : [...prev, skillId],
    );
  };

  const handleAddCertEntry = () => {
    const title = certTitleInput.trim();
    const issuer = certIssuerInput.trim();
    if (!title) {
      toast.error("Certification title is required.");
      return;
    }
    const key = `${title.toLowerCase()}||${issuer.toLowerCase()}`;
    if (
      certEntries.some(
        (e) => `${e.title.toLowerCase()}||${(e.issuer || "").toLowerCase()}` === key,
      )
    ) {
      toast.error("Duplicate certifications are not allowed.");
      return;
    }
    setCertEntries((prev) => [...prev, { title, issuer }]);
    setCertTitleInput("");
    setCertIssuerInput("");
  };

  const groupOptions = collectGroupOptions(draftRootGroup);

  const persistRootGroup = async (nextRoot, successMsg = "Eligibility rule tree saved") => {
    const treeErr = validateRuleTreeClient(nextRoot);
    if (treeErr) {
      toast.error(treeErr);
      return false;
    }
    setSaving(true);
    try {
      const { data } = await customFetch.put(`/jobs/${jobId}/eligibility-rules`, {
        active: true,
        rootGroup: nextRoot,
      });
      const savedRoot = data?.ruleSet?.rootGroup || nextRoot;
      setRuleSet(data?.ruleSet || null);
      setDraftRootGroup(savedRoot);
      toast.success(successMsg);
      return true;
    } catch (error) {
      toast.error(error?.response?.data?.error || "Failed to save eligibility rule tree");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleToggleGroupLogic = (groupId, nextLogic) => {
    setDraftRootGroup((prev) => updateGroupLogic(prev, groupId, nextLogic));
  };

  const handleAddNestedGroup = (parentId) => {
    setDraftRootGroup((prev) => addChildGroup(prev, parentId, "OR"));
  };

  const handleRemoveNestedGroup = (groupId) => {
    setDraftRootGroup((prev) => removeChildGroup(prev, groupId));
    if (targetGroupId === groupId) {
      setTargetGroupId(draftRootGroup.group_id || "root");
    }
  };

  const handleSaveRuleTree = async () => {
    await persistRootGroup(draftRootGroup, "AND/OR eligibility rule tree saved");
  };

  const handleResetRuleTree = () => {
    const savedRoot = ruleSet?.rootGroup || createEmptyGroup("AND", "root");
    setDraftRootGroup(savedRoot);
    setTargetGroupId(savedRoot.group_id || "root");
  };

  const handleAddRule = async () => {
    const errMsg = isCertification
      ? validateCertificationConditionInput({ operator, entries: certEntries })
      : isSkills
        ? validateSkillsConditionInput({ operator, selectedIds: selectedSkillIds })
        : isBatch
          ? validateBatchConditionInput({ operator, selectedBatches })
          : isCourse
            ? validateCourseConditionInput({ operator, selectedIds: selectedCourseIds })
            : isDepartment
              ? validateDepartmentConditionInput({ operator, selectedIds: selectedDeptIds })
              : isHistoricalBacklog
                ? validateHistoricalBacklogInput({ operator, value, secondaryValue })
                : isBacklog
                  ? validateActiveBacklogInput({ operator, value, secondaryValue })
                  : isPercentage
                    ? validatePercentageConditionInput({ operator, value, secondaryValue })
                    : validateCgpaConditionInput({ operator, value, secondaryValue });
    if (errMsg) {
      toast.error(errMsg);
      return;
    }

    const newRule = isCertification
      ? buildCertificationRulePayload({ operator, entries: certEntries })
      : isSkills
        ? buildSkillsRulePayload({
            operator,
            selectedIds: selectedSkillIds,
            skillNames: skillNameMap,
          })
        : isBatch
          ? buildBatchRulePayload({ operator, selectedBatches })
          : isCourse
            ? buildCourseRulePayload({
                operator,
                selectedIds: selectedCourseIds,
                courseNames: courseNameMap,
              })
            : isDepartment
              ? buildDepartmentRulePayload({
                  operator,
                  selectedIds: selectedDeptIds,
                  departmentNames: departmentNameMap,
                })
              : isHistoricalBacklog
                ? buildHistoricalBacklogRulePayload({ operator, value, secondaryValue })
                : isBacklog
                  ? buildActiveBacklogRulePayload({ operator, value, secondaryValue })
                  : isPercentage
                    ? buildPercentageRulePayload({ operator, value, secondaryValue })
                    : buildCgpaRulePayload({ operator, value, secondaryValue });
    const nextRoot = addRuleToGroup(
      draftRootGroup,
      targetGroupId || draftRootGroup.group_id,
      newRule,
    );
    const ok = await persistRootGroup(
      nextRoot,
      isCertification
        ? "Certification eligibility condition saved"
        : isSkills
          ? "Skills eligibility condition saved"
          : isBatch
            ? "Batch eligibility condition saved"
            : isCourse
              ? "Course eligibility condition saved"
              : isDepartment
                ? "Department eligibility condition saved"
                : isHistoricalBacklog
                  ? "Historical backlog eligibility condition saved"
                  : isBacklog
                    ? "Active backlog eligibility condition saved"
                    : isPercentage
                      ? "Percentage eligibility condition saved"
                      : "CGPA eligibility condition saved",
    );
    if (ok) {
      setValue("");
      setSecondaryValue("");
      setSelectedDeptIds([]);
      setSelectedCourseIds([]);
      setSelectedBatches([]);
      setSelectedSkillIds([]);
      setCertEntries([]);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    const nextRoot = removeRuleFromGroup(draftRootGroup, ruleId);
    await persistRootGroup(nextRoot, "Eligibility rule removed");
  };

  if (!jobId) return null;

  const renderGroupNode = (group, depth = 1) => (
    <div
      key={group.group_id}
      className={`rounded-xl border p-3 space-y-2 ${
        depth === 1 ? "bg-white border-indigo-200" : "bg-indigo-50/40 border-indigo-200 ml-3"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <select
            value={group.logic || "AND"}
            onChange={(e) => handleToggleGroupLogic(group.group_id, e.target.value)}
            className="px-2 py-1 border border-slate-200 rounded-lg text-[11px] font-extrabold text-[#3730a3] bg-white"
          >
            <option value="AND">AND</option>
            <option value="OR">OR</option>
          </select>
          <span className="text-[11px] font-bold text-slate-500">
            {depth === 1 ? "Root Group" : `Nested Group (${group.group_id})`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {depth < MAX_RULE_GROUP_DEPTH && (
            <button
              type="button"
              onClick={() => handleAddNestedGroup(group.group_id)}
              className="text-[11px] font-bold text-[#3730a3] hover:underline px-2 py-0.5 rounded bg-indigo-50"
            >
              + Add Group
            </button>
          )}
          {depth > 1 && (
            <button
              type="button"
              onClick={() => handleRemoveNestedGroup(group.group_id)}
              className="text-[11px] font-bold text-rose-600 hover:underline px-2 py-0.5 rounded bg-rose-50"
            >
              Remove Group
            </button>
          )}
        </div>
      </div>

      {(group.rules || []).length > 0 && (
        <div className="space-y-1.5">
          {(group.rules || []).map((r) => (
            <div
              key={r.rule_id}
              className="flex items-center justify-between bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700"
            >
              <span>{formatRuleSummary(r)}</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleDeleteRule(r.rule_id)}
                className="text-rose-500 hover:text-rose-700 p-1"
                title="Remove condition"
              >
                <FiTrash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {(group.groups || []).length > 0 && (
        <div className="space-y-2">
          {(group.groups || []).map((child) => renderGroupNode(child, depth + 1))}
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-indigo-50/50 rounded-2xl border border-indigo-100 p-5 space-y-4 mt-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FiShield className="w-4 h-4 text-[#3730a3]" />
          <h4 className="text-[11px] font-extrabold text-slate-700 uppercase tracking-wider">
            AND/OR Eligibility Rule Builder
          </h4>
        </div>
        <div className="flex items-center gap-2">
          {ruleSet?.ruleSetVersion && (
            <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded">
              v{ruleSet.ruleSetVersion}
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleResetRuleTree}
            className="text-[11px] font-bold text-slate-600 hover:text-slate-800 px-2 py-1 rounded bg-white border border-slate-200"
          >
            Reset
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveRuleTree}
            className="text-[11px] font-bold text-white bg-[#3730a3] hover:bg-[#2e288a] px-2.5 py-1 rounded disabled:opacity-60"
          >
            Save Rule Tree
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-xs font-semibold text-slate-400">Loading eligibility rules...</p>
      ) : (
        <>
          {renderGroupNode(draftRootGroup, 1)}

          {groupOptions.length > 1 && (
            <div className="flex items-center gap-2">
              <label className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">
                Add Condition To Group:
              </label>
              <select
                value={targetGroupId}
                onChange={(e) => setTargetGroupId(e.target.value)}
                className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-semibold bg-white"
              >
                {groupOptions.map((opt) => (
                  <option key={opt.group_id} value={opt.group_id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5 items-end">
            <div>
              <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                Condition
              </label>
              <select
                value={conditionType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setConditionType(nextType);
                  setOperator(
                    nextType === "DEPARTMENT" ||
                      nextType === "COURSE" ||
                      nextType === "BATCH" ||
                      nextType === "SKILLS" ||
                      nextType === "CERTIFICATION"
                      ? "IN"
                      : nextType === "ACTIVE_BACKLOGS" || nextType === "HISTORICAL_BACKLOGS"
                        ? "LTE"
                        : "GTE",
                  );
                  setValue("");
                  setSecondaryValue("");
                  setSelectedDeptIds([]);
                  setSelectedCourseIds([]);
                  setSelectedBatches([]);
                  setSelectedSkillIds([]);
                  setCertEntries([]);
                }}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
              >
                <option value="CGPA">CGPA</option>
                <option value="PERCENTAGE">Percentage</option>
                <option value="ACTIVE_BACKLOGS">Active Backlogs</option>
                <option value="HISTORICAL_BACKLOGS">Historical Backlogs</option>
                <option value="DEPARTMENT">Department</option>
                <option value="COURSE">Course</option>
                <option value="BATCH">Batch</option>
                <option value="SKILLS">Skills</option>
                <option value="CERTIFICATION">Certification</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                {isCertification
                  ? "Certification Operator"
                  : isSkills
                    ? "Skills Operator"
                    : isBatch
                      ? "Batch Operator"
                      : isCourse
                        ? "Course Operator"
                        : isDepartment
                          ? "Department Operator"
                          : isHistoricalBacklog
                            ? "Historical Backlog Operator"
                            : isBacklog
                              ? "Backlog Operator"
                              : isPercentage
                                ? "Percentage Operator"
                                : "CGPA Operator"}
              </label>
              <select
                value={operator}
                onChange={(e) => {
                  const nextOp = e.target.value;
                  setOperator(nextOp);
                  if ((nextOp === "EQ" || nextOp === "NEQ") && selectedDeptIds.length > 1) {
                    setSelectedDeptIds([selectedDeptIds[0]]);
                  }
                  if ((nextOp === "EQ" || nextOp === "NEQ") && selectedCourseIds.length > 1) {
                    setSelectedCourseIds([selectedCourseIds[0]]);
                  }
                  if ((nextOp === "EQ" || nextOp === "NEQ") && selectedBatches.length > 1) {
                    setSelectedBatches([selectedBatches[0]]);
                  }
                }}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
              >
                {operators.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
            </div>

            {isCertification ? (
              <div className="md:col-span-2 space-y-1.5">
                <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">
                  Required Certifications
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={certTitleInput}
                    onChange={(e) => setCertTitleInput(e.target.value)}
                    placeholder="Certification title (e.g. AWS Developer)"
                    className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                  />
                  <input
                    type="text"
                    value={certIssuerInput}
                    onChange={(e) => setCertIssuerInput(e.target.value)}
                    placeholder="Issuer (optional)"
                    className="w-32 px-2.5 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddCertEntry}
                    className="px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold"
                  >
                    +
                  </button>
                </div>
                {certEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {certEntries.map((c, idx) => (
                      <span
                        key={`${c.title}-${idx}`}
                        className="inline-flex items-center gap-1 bg-white border border-slate-200 px-2 py-0.5 rounded-lg text-[11px] font-semibold text-slate-700"
                      >
                        {c.title}
                        {c.issuer ? ` (${c.issuer})` : ""}
                        <button
                          type="button"
                          onClick={() =>
                            setCertEntries((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-500 font-bold ml-1"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : isSkills ? (
              <div className="md:col-span-2 space-y-1.5">
                <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider">
                  Required Skills
                </label>
                <input
                  type="text"
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder="Search skills..."
                  className="w-full px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                />
                {skillsList.length === 0 ? (
                  <p className="text-[11px] text-slate-400 font-semibold py-1">No matching skills found.</p>
                ) : (
                  <div className="max-h-24 overflow-y-auto bg-white border border-slate-200 rounded-xl p-2 space-y-1">
                    {skillsList.map((skill) => {
                      const sId = String(skill._id);
                      const checked = selectedSkillIds.includes(sId);
                      return (
                        <label
                          key={sId}
                          className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleSkill(sId)}
                          />
                          <span>{skill.name || skill.skill_name || sId}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : isBatch ? (
              <div className="md:col-span-2">
                <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                  Eligible Batches
                </label>
                <div className="max-h-28 overflow-y-auto bg-white border border-slate-200 rounded-xl p-2 grid grid-cols-2 gap-1">
                  {STANDARD_BATCH_OPTIONS.map((batchVal) => {
                    const checked = selectedBatches.includes(batchVal);
                    return (
                      <label
                        key={batchVal}
                        className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        <input
                          type={operator === "EQ" || operator === "NEQ" ? "radio" : "checkbox"}
                          name="batch-select"
                          checked={checked}
                          onChange={() => handleToggleBatch(batchVal)}
                        />
                        <span>{batchVal}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : isCourse ? (
              <div className="md:col-span-2">
                <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                  Eligible Courses
                </label>
                {courses.length === 0 ? (
                  <p className="text-[11px] text-slate-400 font-semibold py-2">
                    No courses available for this institution.
                  </p>
                ) : (
                  <div className="max-h-28 overflow-y-auto bg-white border border-slate-200 rounded-xl p-2 space-y-1">
                    {courses.map((course) => {
                      const courseId = String(course._id);
                      const checked = selectedCourseIds.includes(courseId);
                      return (
                        <label
                          key={courseId}
                          className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <input
                            type={operator === "EQ" || operator === "NEQ" ? "radio" : "checkbox"}
                            name="course-select"
                            checked={checked}
                            onChange={() => handleToggleCourse(courseId)}
                          />
                          <span>{course.degree_name || course.course_name || courseId}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : isDepartment ? (
              <div className="md:col-span-2">
                <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                  Eligible Departments
                </label>
                {departments.length === 0 ? (
                  <p className="text-[11px] text-slate-400 font-semibold py-2">
                    No departments available for this institution.
                  </p>
                ) : (
                  <div className="max-h-28 overflow-y-auto bg-white border border-slate-200 rounded-xl p-2 space-y-1">
                    {departments.map((dept) => {
                      const deptId = String(dept._id);
                      const checked = selectedDeptIds.includes(deptId);
                      return (
                        <label
                          key={deptId}
                          className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <input
                            type={operator === "EQ" || operator === "NEQ" ? "radio" : "checkbox"}
                            name="dept-select"
                            checked={checked}
                            onChange={() => handleToggleDepartment(deptId)}
                          />
                          <span>{dept.branch_name || dept.department_name || deptId}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                    {operator === "BETWEEN"
                      ? isHistoricalBacklog
                        ? "Minimum historical backlogs"
                        : isBacklog
                          ? "Minimum active backlogs"
                          : isPercentage
                            ? "Minimum percentage"
                            : "Minimum CGPA"
                      : isHistoricalBacklog
                        ? "Historical Backlogs"
                        : isBacklog
                          ? "Active Backlogs"
                          : isPercentage
                            ? "Percentage"
                            : "CGPA Value"}
                  </label>
                  <input
                    type="number"
                    step={isAnyBacklog ? "1" : "0.01"}
                    min="0"
                    max={isAnyBacklog ? "50" : isPercentage ? "100" : "10"}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={isAnyBacklog ? "e.g. 2" : isPercentage ? "e.g. 60" : "e.g. 7.0"}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                  />
                </div>

                {operator === "BETWEEN" && (
                  <div>
                    <label className="block text-[10px] font-extrabold text-slate-500 uppercase tracking-wider mb-1">
                      {isHistoricalBacklog
                        ? "Maximum historical backlogs"
                        : isBacklog
                          ? "Maximum active backlogs"
                          : isPercentage
                            ? "Maximum percentage"
                            : "Maximum CGPA"}
                    </label>
                    <input
                      type="number"
                      step={isAnyBacklog ? "1" : "0.01"}
                      min="0"
                      max={isAnyBacklog ? "50" : isPercentage ? "100" : "10"}
                      value={secondaryValue}
                      onChange={(e) => setSecondaryValue(e.target.value)}
                      placeholder={isAnyBacklog ? "e.g. 2" : isPercentage ? "e.g. 80" : "e.g. 9.0"}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                    />
                  </div>
                )}
              </>
            )}

            <div>
              <button
                type="button"
                disabled={saving}
                onClick={handleAddRule}
                className="w-full bg-[#3730a3] hover:bg-[#2e288a] text-white font-bold py-2 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                <FiPlus className="w-3.5 h-3.5" />{" "}
                {isCertification
                  ? "Add Certification Rule"
                  : isSkills
                    ? "Add Skills Rule"
                    : isBatch
                      ? "Add Batch Rule"
                      : isCourse
                        ? "Add Course Rule"
                        : isDepartment
                          ? "Add Department Rule"
                          : isHistoricalBacklog
                            ? "Add Historical Rule"
                            : isBacklog
                              ? "Add Backlog Rule"
                              : isPercentage
                                ? "Add Percentage Rule"
                                : "Add CGPA Rule"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default EligibilityRulesSection;
