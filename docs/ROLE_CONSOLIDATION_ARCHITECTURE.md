# THE SPOT CAMPUS — CANONICAL ROLE ARCHITECTURE & MIGRATION GUIDE

## 1. Legacy-to-Canonical Role Mapping

| Legacy Role(s) | Canonical Role | Notes |
| --- | --- | --- |
| `Admin`, `Super Admin` | `Super Admin` | Full platform governance (`tbl_admin` + `RBAC_MANAGE`). |
| `University`, `University Admin` | `University Admin` | Distinct university-level scope (`tbl_university`). |
| `College`, `College Admin` | `College Admin` | Distinct college/institute-level scope (`tbl_college`). |
| `TPO`, `TPO / Placement Officer` | `TPO / Placement Officer` | College placement operations (`tbl_tpo`). |
| `Department Placement Coordinator`, `Department Coordinator` | `Department Placement Coordinator` | Department-scoped placement coordination (`tbl_user`). |
| `Exam Coordinator`, `Faculty`, `Trainer`, `Academic & Training Coordinator` | `Academic & Training Coordinator` | **Merge A**: Independent module permissions required per user (`tbl_user`). |
| `Student` | `Student` | Student portal & mobile app (`tbl_student`). |
| `Company`, `Recruiter`, `Company HR`, `Recruiter / Company HR` | `Recruiter / Company HR` | Single company-side ecosystem (`tbl_company` + `tbl_user` + `tbl_company_recruiter`). |
| `Evaluator`, `Mentor`, `Evaluator & Mentor` | `Evaluator & Mentor` | **Merge B**: Independent module & assignment-scoped permissions (`tbl_user`). |

---

## 2. Existing Role Inventory

- `tbl_admin` (`server/src/modules/auth/admin.model.js`) — `Admin` (`Super Admin`)
- `tbl_university` (`server/src/modules/university/university.model.js`) — `University` (`University Admin`)
- `tbl_college` (`server/src/modules/college/college.model.js`) — `College` (`College Admin`)
- `tbl_tpo` (`server/src/modules/tpo/tpo.model.js`) — `TPO` (`TPO / Placement Officer`)
- `tbl_student` (`server/src/modules/student/student.model.js`) — `Student`
- `tbl_company` (`server/src/modules/company/company.model.js`) & `tbl_company_recruiter` — `Company` / `Recruiter` (`Recruiter / Company HR`)
- `tbl_user` (`server/src/modules/auth/user.model.js`) — Canonical individual identity table now supporting `Recruiter / Company HR`, `Department Placement Coordinator`, `Academic & Training Coordinator`, `Evaluator & Mentor`, and legacy role values.

---

## 3. Module-Wise Permission Matrix

> **Critical Invariant:** A merged role does **not** automatically grant all permissions of its merged legacy roles. Every permission is independently assignable and revocable via `PATCH /api/rbac/users/:userId/permissions`.

### Academic & Training Coordinator (`server/src/rbac/roleRegistry.js`)
- `EXAM_MANAGE`, `QUESTION_BANK_MANAGE`, `TEST_SERIES_MANAGE`, `PRACTICE_TEST_MANAGE`, `ASSIGNMENT_MANAGE`, `EXAM_EVALUATION_MANAGE`
- `TRAINING_PROGRAM_MANAGE`, `TRAINING_BATCH_MANAGE`, `ATTENDANCE_MANAGE`, `TRAINING_ASSESSMENT_MANAGE`, `CERTIFICATE_MANAGE`, `STUDENT_PERFORMANCE_VIEW`

### Evaluator & Mentor (`server/src/rbac/roleRegistry.js`)
- `ASSIGNED_EXAM_EVALUATE`, `ASSIGNED_INTERVIEW_EVALUATE`, `CANDIDATE_SCORING`, `INTERVIEW_FEEDBACK_WRITE`
- `ASSIGNED_STUDENT_MENTOR`, `CAREER_GUIDANCE_WRITE`, `IMPROVEMENT_PLAN_MANAGE`, `EVALUATION_HISTORY_VIEW`

### Department Placement Coordinator
- `DEPARTMENT_STUDENT_VIEW`, `DEPARTMENT_ELIGIBILITY_VIEW`, `DEPARTMENT_DRIVE_COORDINATE`, `DEPARTMENT_REPORT_VIEW`

---

## 4. Scope & Assignment Enforcement

Implemented in `server/src/rbac/rbac.service.js` (`enforceResourceScope`) and `server/src/middleware/authMiddleware.js` (`requireModulePermissions`, `requireScopedAccess`):
- **University & College Scope:** Cross-university and cross-college access throws `UnauthorizedError` (403).
- **Department Scope:** Cross-department access throws `UnauthorizedError` (403) when `department_ids` scope is present or for `Department Placement Coordinator`.
- **Assignment Scope (`Evaluator & Mentor`):** Access to `/api/rbac/evaluator-mentor/exams/:examId`, `/interviews/:interviewId`, and `/students/:studentId/mentoring` is blocked unless the target ID is in `assigned_exam_ids`, `assigned_interview_ids`, or `assigned_student_ids`.

---

## 5. Database Migration & Rollback Instructions

Migration file: `server/src/migrations/20261208_001_canonical_role_consolidation.js`

1. **Take backup before running in production.**
2. **Dry-run preview:**
   ```bash
   cd server
   npm run migrate:dry-run
   ```
3. **Apply migration (idempotent, preserves user IDs & historical records, does not delete legacy collections):**
   ```bash
   npm run migrate:up
   ```
4. **Verify status:**
   ```bash
   npm run migrate:status
   ```
5. **Rollback (if needed):**
   ```bash
   npm run migrate:rollback
   ```
   `down()` restores `role` from `migration_meta.migrated_from_role` (or `legacy_role`) and unsets `canonical_role` and `migration_meta` without deleting any users or historical evaluations.
