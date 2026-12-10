# COMPANY EXAM PAPER OWNERSHIP & AUTHORIZATION SECURITY REPORT

## 1. Vulnerability Reproduction & Ownership Model Audit

Inspected `server/src/modules/exam/exam.model.js`, `paper.model.js`, `paper.route.js`, and `paper.controller.js`:
1. **`getAllPaper` (`GET /api/paper/:id`) & `getPaperWithProctoring` (`GET /api/paper/:paperId/proctoring`)**:
   - Checked `req.user.role !== "Admin" && exam.company_id?.toString() !== req.user.userId`, which failed to resolve `Recruiter / Company HR` memberships via `tbl_company_recruiter` (`resolveCompanyRecruitmentActor`) and did not normalize `Super Admin`.
   - Missing `ObjectId` validation on `:id` / `:paperId`.
2. **`autoSubmitPaper` (`POST /api/paper/:paperId/auto-submit`)**:
   - Lacked duplicate finalization check (`submitted`, `auto_submitted`, `evaluated`), lacked client grading/status tamper rejection (`score`, `trustScore`, `status`), and did not enforce company membership + audit reason for administrative auto-submits.
3. **`deletePaper` (`DELETE /api/paper/:id`)**:
   - Physically deleted `tbl_paper` documents (`findByIdAndDelete`) even when linked to active (`in_progress`) or historical (`submitted`, `auto_submitted`, `evaluated`) attempts, without `resolveCompanyRecruitmentActor` membership checks or audit logging.

---

## 2. Updated APIs, Ownership Rules & Archive Policy

- **Unified Ownership Helper (`authorizeCompanyExamAccess` in `paper.controller.js`)**:
  - `Super Admin`: authorized with audit logging.
  - `Recruiter / Company HR`: verified via `resolveCompanyRecruitmentActor` (active `tbl_company_recruiter` membership + required permission `VIEW_CANDIDATES` or `MANAGE_APPLICATIONS` + `exam.company_id === ctx.effectiveCompanyId`).
  - `College Admin`, `TPO / Placement Officer`, `Academic & Training Coordinator`, `Evaluator & Mentor`: read-only within college scope, with `exam.questions` answer keys (`isCorrect`) stripped via `sanitizeExamForRead`.
- **Auto-Submit (`autoSubmitPaper`)**:
  - Rejects `score`/`trustScore`/`status` tampering (`403 GRADING_TAMPER_BLOCKED`), prevents duplicate finalization (`409 ALREADY_FINALIZED`), enforces `Student` ownership or owning company/admin authorization with mandatory `reason` and `COMPANY_PAPER_ADMIN_AUTO_SUBMIT` audit log.
- **Non-Destructive Archive (`deletePaper`)**:
  - Blocks deletion of active `in_progress` attempts (`409 ACTIVE_ATTEMPT_IN_PROGRESS`).
  - Archives completed/historical papers (`is_archived: true`, `archived_at`, `archived_by`, `archive_reason`) instead of calling `findByIdAndDelete`, preserving attempt history and logging `COMPANY_PAPER_ARCHIVED`.

---

## 3. Migration Requirements

- **No destructive database migration required.** `PaperSchema` (`server/src/modules/exam/paper.model.js`) adds backward-compatible optional fields (`is_archived` defaulting to `false`, `archived_at`, `archived_by`, `archive_reason`), and `getAllPaper` queries `{ is_archived: { $ne: true } }` so all existing records continue working immediately.
