# Subscription Enforcement Audit & Remediation Report

**Project:** The Spot Campus (`thespotcampusfinal`) | **Date:** 2026-12-08

---

## 1. Existing Subscription Policy Discovered
- **Student Subscription (`tbl_payment` + `RecruitmentPlan` `plan_for: "student"`):** Active when `status === "Paid"`, `expires_at > now`, and `is_active !== false`, with plan feature flags `exam_preparation_enabled` and `cv_builder_enabled`.
- **Company / Recruiter Subscription (`RecruitmentSubscription` + `RecruitmentPlan` `plan_for: "company"`):** Active when `status === "Paid"`, `is_active === true`, and `expires_at > now` (enforces `max_interviews_per_month` on interview scheduling; `Company` & `Recruiter` are company-side roles).

---

## 2. Route-Wise Classification Matrix

| Route Group | Classification | Enforcement |
|---|---|---|
| `/api/recruitment-subscription/plans/active`, `/api/payment/webhook`, `/api/recruitment-subscription/webhook` | **Public / Signature-Verified** | No JWT on `/plans/active`; HMAC-SHA256 `timingSafeEqual` on webhooks |
| `/api/payment/*` (excl. `GET /` Admin), `/api/recruitment-subscription/check`, `/api/academic-profile`, `/api/skills`, `/api/projects`, `/api/certifications`, `/api/internships`, `/api/resume-versions`, `/api/documents`, `/api/profile-completeness`, `/api/profile-policy`, `/api/jobs/student`, `/api/placement-drives` | **Authenticated / Subscription-Exempt** | `authenticateUser` (+ role/ownership checks) |
| `/api/preparation/*` (Subjects, Questions, Mock Tests, Daily Challenge, Bookmarks, PDFs, Progress) | **Subscription Required (`exam_preparation_enabled`)** | `requireStudentSubscription` (`Admin` exempt; `Student` verified active Paid; other roles `403`) |
| `/api/cv-templates/compile`, `/api/cv-templates/download-pdf`, `/api/student/resume/me`, `/api/student/resume/ai-summaries` | **Subscription Required (`cv_builder_enabled`)** | `requireSubscriptionFeature("cv_builder_enabled")` (`Admin` exempt; `Student` verified active Paid; other roles `403`) |
| `POST /api/application/apply/:id` | **Subscription Required (`Student`)** | Centralized `getActiveStudentSubscription(req.user.userId)` |
| `/api/interviews/schedule`, `/api/interviews/bulk-schedule` | **Subscription Limit Check (`Company`/`Recruiter`)** | Centralized `getActiveCompanySubscription(effectiveCompanyId)` (`max_interviews_per_month`) |
| `/api/recruitment-subscription/order`, `/verify`, `/my`, `/check/:id` | **Role & Ownership Restricted** | `Company` + `Recruiter` allowed; `/check/:id` enforces `Admin` or own `effectiveCompanyId` |

---

## 3. Files Changed & Reason
1. `server/src/services/subscription.service.js` — Centralized `getActiveStudentSubscription`, `getActiveCompanySubscription`, `verifyRazorpaySignature` (`timingSafeEqual`), and idempotent `processRazorpayWebhook`.
2. `server/src/middleware/authMiddleware.js` — Added reusable `requireSubscriptionFeature(featureKey, { exemptRoles })` and updated `requireStudentSubscription` to block unauthorized non-Student roles, check `is_active !== false`, and enforce plan feature flags.
3. `server/src/modules/student/cvTemplate.route.js` & `student.route.js` — Closed server-side AI CV / resume subscription bypasses (`cv_builder_enabled`).
4. `server/src/modules/application/application.controller.js` & `interview/interview.controller.js` — Replaced inline duplicate subscription queries with centralized service calls.
5. `server/src/modules/subscription/subscription.route.js`, `subscription.controller.js`, `payment.route.js` — Added `Recruiter` role support, IDOR protection on `/check/:id`, `timingSafeEqual` + idempotency on `verifySubscriptionPayment`, and Razorpay `/webhook` endpoints.
6. `client/src/utils/customFetch.js` — Dispatches `subscription:required` event on `403` `requiresSubscription` responses alongside component upgrade flows.
7. `server/tests/subscription.enforcement.test.js` & `server/package.json` — Added & wired subscription security/regression tests.

---

## 4. Remaining Issues & Risks
- Pre-existing `test:node` suite had `33` failures out of `698` tests across unrelated modules (`SRV_ALL:1`).
- `client/` `test:vitest` reported `No test files found` for `tests/*.test.jsx` (`test:node` passed; ESLint `0` errors; `vite build` **PASS** in `6.72s`).
- `checkSubscription` in `subscription.controller.js` retains the pre-existing `"Enterprise Free (Company)"` mock response for `role === "Company"` to preserve backward compatibility.
