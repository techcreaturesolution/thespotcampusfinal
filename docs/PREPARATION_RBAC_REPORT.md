# PREPARATION & EXAM ADMINISTRATION RBAC REPORT

## 1. Preparation & Exam API Inventory & Authorization Matrix

| Route | Method | Role(s) Allowed | Required Permission |
| --- | --- | --- | --- |
| `/api/preparation/subjects` | `GET` | Super Admin, Academic & Training Coordinator, College Admin, TPO | `preparation.subject.view` |
| `/api/preparation/subjects` | `POST` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.subject.create` |
| `/api/preparation/subjects/:id` | `PATCH` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.subject.update` |
| `/api/preparation/subjects/:id` | `DELETE` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.subject.delete` |
| `/api/preparation/subjects/categories` | `POST` / `DELETE` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.subject.create` / `.delete` |
| `/api/preparation/questions` | `GET` | Super Admin, Academic & Training Coordinator, College Admin, TPO | `preparation.question.view` |
| `/api/preparation/questions`, `/bulk`, `/import` | `POST` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.question.create` |
| `/api/preparation/questions/:id` | `PATCH` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.question.update` |
| `/api/preparation/questions/:id`, `/bulk-delete` | `DELETE` / `POST` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.question.delete` |
| `/api/preparation/mock-tests` | `GET` | Super Admin, Academic & Training Coordinator, College Admin, TPO | `preparation.exam.view` |
| `/api/preparation/mock-tests`, `/daily-challenge/create` | `POST` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.exam.create` |
| `/api/preparation/mock-tests/:id` | `PATCH` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.exam.update` |
| `/api/preparation/mock-tests/:id` | `DELETE` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.exam.delete` |
| `/api/preparation/pdfs` | `GET` | Super Admin, Academic & Training Coordinator, College Admin, TPO | `preparation.material.view` |
| `/api/preparation/pdfs/:id/download` | `GET` | Authenticated (Student active/college-scoped; Staff college-scoped) | Role + College Scope + Audit |
| `/api/preparation/pdfs`, `/:id` | `POST`, `PATCH`, `DELETE` | Super Admin, Academic & Training Coordinator, College Admin | `preparation.material.manage` |
| `/api/exam/*` | `GET` / `POST` / `PATCH` / `DELETE` | View: Super Admin, Recruiter/Company HR, College/TPO, Coordinator, Evaluator; Manage: Super Admin, Recruiter/Company HR, Coordinator | Role + Company Ownership |
| `/api/paper/*` | `GET` / `POST` / `DELETE` | Student submit/proctoring; View: Admin/Company/College/TPO/Coordinator/Evaluator; Delete: Super Admin, Recruiter/Company HR | Role + Company Ownership |
| `/api/test-series/*`, `/scheduled-practice/*` | Manager routes | Super Admin, TPO, College Admin, Academic & Training Coordinator | `authorizePermissions` |

---

## 2. Reusable RBAC & Scope Middleware (`server/src/middleware/authMiddleware.js`)

Exported unified middlewares without duplicating role registries:
- `requireAuthentication`
- `requireRole(...roles)`
- `requirePermission(...permissions)`
- `requireCollegeScope(resolveResource)`
- `requireUniversityScope(resolveResource)`
- `requireDepartmentScope(resolveResource)`
- `requireAssignmentOwnership(resolveResource)`
- Updated `requireStudentSubscription` to normalize canonical roles and exempt preparation staff (`Academic & Training Coordinator`, `College Admin`, `TPO / Placement Officer`, `Evaluator & Mentor`, `Super Admin`) from student subscription checks while enforcing route-level RBAC.

---

## 3. File & PDF Security (`pdfmaterial.model.js`, `pdfmaterial.controller.js`)

- Added `is_private`, `college_id`, and `created_by` metadata fields to `PdfMaterial`.
- Replaced `{ ...req.body }` spread in `updatePdfMaterial` with an explicit allowlist.
- Added PDF MIME/extension validation (`assertValidPdfUpload`).
- Added `GET /api/preparation/pdfs/:id/download` (`getProtectedPdfDownload`) with active/private/college-scope enforcement and `PDF_MATERIAL_DOWNLOAD` audit logging.

---

## 4. Frontend Integration

- Updated [roleUtils.js](file:///d:/Ravi/Radhe/thespotcampusfinal/client/src/common/utils/roleUtils.js) with granular `preparation.*` permission constants.
- Updated [App.jsx](file:///d:/Ravi/Radhe/thespotcampusfinal/client/src/App.jsx) and [DashboardLayout.jsx](file:///d:/Ravi/Radhe/thespotcampusfinal/client/src/common/pages/DashboardLayout.jsx) so `Academic & Training Coordinator` sees preparation links matching their granted permissions.
