# APPLICATION UPDATE & DELETE AUTHORIZATION SECURITY REPORT

## 1. Vulnerability Reproduction & Pre-Fix Audit Findings

Inspected `server/src/modules/application/application.route.js`, `application.controller.js`, `application.service.js`, and `application.model.js`:
- `DELETE /api/application/:id` (`deleteApplication`) had already been hardened in Step 6 to return `405 PHYSICAL_DELETE_DISABLED` without invoking `findByIdAndDelete`.
- `PATCH /api/application/:id` (`updateApplication`) had remaining security & canonical RBAC gaps:
  1. **Missing `ObjectId` Validation**: Invalid `:id` triggered an unhandled Mongoose `CastError` (`500`).
  2. **Legacy Role String Comparisons**: Checked raw `user.role === "Company"`, `"Admin"`, `"College"`, `"TPO"` instead of canonical role normalization (`Super Admin`, `College Admin`, `TPO / Placement Officer`, `Recruiter / Company HR`, `Department Placement Coordinator`).
  3. **Mass Assignment / Protected Field Silence**: Protected fields (`student_id`, `job_id`, `company_id`, `institute_id`, `eligibility_status`, `offer_status`, `status_version`, `withdrawn_at`, etc.) were not explicitly rejected when sent by attackers.
  4. **Unrestricted Fallback Update (`findByIdAndUpdate`)**: When `final_result`, `round_status`, or `current_round` were sent without `canonical_status`, updates bypassed `transitionApplicationStatus`, terminal-status locks, optimistic concurrency (`status_version`), and audit logging.
  5. **Company ID Fallback Bug**: `application.job_id?.job_company_id?.toString() || application.job_id?.toString()` fell back to the job's own ID if `job_company_id` was absent.
  6. **Missing TPO Degree & Department Coordinator Scope**: `TPO` degree scope (`tpo_degree_id`) and `Department Placement Coordinator` (`DEPARTMENT_DRIVE_COORDINATE` + `departmentIds`) were not enforced in `updateApplication` or `assertCanShortlistApplication`.

---

## 2. Updated Controllers, Services & Authorization

- **`server/src/modules/application/application.controller.js` (`updateApplication`)**:
  - Validates `mongoose.Types.ObjectId.isValid(id)` (`400` on invalid ID).
  - Rejects any request containing `PROTECTED_APPLICATION_FIELDS` (`403 MASS_ASSIGNMENT_BLOCKED`).
  - Normalizes roles via `normalizeRole(user.canonicalRole || user.role)`.
  - Enforces ownership/scope per canonical role:
    - `Student`: own `student_id` only; blocked in terminal statuses (`WITHDRAWN`, `REJECTED`, `SELECTED`); can only withdraw or update allowlisted `student_decision` / `student_reason`.
    - `Recruiter / Company HR`: verified via `resolveCompanyRecruitmentActor` (`MANAGE_APPLICATIONS` permission) and strict `job_company_id` match.
    - `College Admin`: strict `studentInstituteId === user.userId` match.
    - `TPO / Placement Officer`: strict `tpoInstituteId === studentInstituteId` + `tpo_degree_id` match.
    - `Department Placement Coordinator`: requires `DEPARTMENT_DRIVE_COORDINATE` permission + `collegeId` + `departmentIds` containing student's `branch_id`.
    - `Super Admin`: audited via `recordAuditLog`.
  - Uses atomic `findOneAndUpdate({ _id: id, status_version }, { $set: updates })` for non-transition allowlisted updates and blocks updates on terminal statuses.
- **`server/src/modules/application/application.service.js`**:
  - Updated `SHORTLISTER_ROLES`, `assertCanShortlistApplication`, `shortlistApplication`, `bulkShortlistApplications`, and `bulkUpdateApplicationStatus` to use `normalizeRole` and enforce `Department Placement Coordinator` college/department scope.

---

## 3. Field Allowlists

- **Protected (Explicitly Blocked `403 MASS_ASSIGNMENT_BLOCKED`)**: `_id`, `student_id`, `studentId`, `job_id`, `jobId`, `company_id`, `companyId`, `institute_id`, `instituteId`, `college_id`, `collegeId`, `university_id`, `universityId`, `placement_drive_id`, `eligibility_status`, `eligibility_rule_version`, `eligibility_evaluated_at`, `eligibility_evaluation_id`, `application_owner`, `selection_result`, `offer_status`, `withdrawn_at`, `withdrawn_by`, `status_version`, `resume_id`, `resume_version_id`, `resume_snapshot`, `created_by`, `updated_by`.
- **Student Allowlist**: `student_decision`, `student_reason`, withdrawal via `canonical_status: "WITHDRAWN"` / `round_status: "withdrawn"`.
- **Recruiter / Company HR Allowlist**: `canonical_status`, `newStatus`, `status`, `application_status`, `application_current_status`, `company_reason`, `current_round`, `total_rounds`, `round_status`, `final_result`.
- **College Admin / TPO / Department Coordinator Allowlist**: `canonical_status`, `newStatus`, `status`, `application_status`.

---

## 4. Automated Security Test Results

Executed `node --test tests/applicationUpdateDeleteSecurity.test.js tests/applicationSecurityRemediation.test.js`:
- **12/12 tests passed (`APP_SEC_EXIT=0`)**, verifying:
  - Student own-application update (`200`) vs cross-student update (`403`)
  - Student delete disabled (`405 PHYSICAL_DELETE_DISABLED`)
  - Cross-company Recruiter update blocked (`403`)
  - Cross-college TPO update blocked (`403`)
  - Cross-department Coordinator update blocked (`403`)
  - Unauthorized Student status escalation (`SELECTED`) blocked (`403`)
  - Mass assignment attack blocked (`403 MASS_ASSIGNMENT_BLOCKED`)
  - Invalid ObjectId rejected (`400`)
  - Bulk update role & department scope enforcement

---

## 5. Files Changed

1. `server/src/modules/application/application.controller.js`
2. `server/src/modules/application/application.service.js`
3. `server/tests/applicationUpdateDeleteSecurity.test.js`
4. `APPLICATION_SECURITY_REPORT.md`

---

## 6. Remaining Risks

- Legacy integration suites (`applicationWithdrawal.test.js`, `bulkStatusUpdates.test.js`) require a live/configured MongoDB connection when run directly and were not executed against a live MongoDB instance in this offline verification pass; unit/mocked security tests verified all authorization and allowlist invariants.
