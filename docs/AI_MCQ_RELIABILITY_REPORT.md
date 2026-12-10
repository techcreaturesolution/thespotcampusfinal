# AI QUESTION GENERATION RELIABILITY & REVIEW REPORT

## 1. Audit Findings (`server/src/utils/generateMCQs.js` & `exam.controller.js`)

- `generateMCQs.js` had previously removed its hardcoded mock-question array, **but** still had:
  1. `validateQuestionStructure` silently fabricating `validOptions[0].isCorrect = true` when AI omitted an answer key (`correctCount === 0`).
  2. No standardized AI response contract (`success`, `provider`, `generationStatus`, `generatedQuestions`, `errorCode`, `userSafeMessage`, `requestId`).
  3. SDK-internal retries without failure classification, explicit exponential backoff, or audit/monitoring records.
  4. `createExamFromJD` auto-publishing AI-generated exams without a `Draft` / `PENDING_REVIEW` human approval step and leaking raw `error.message` on failure.

---

## 2. Standardized AI Response Contract & Retry Management

Implemented in [generateMCQs.js](file:///d:/Ravi/Radhe/thespotcampusfinal/server/src/utils/generateMCQs.js):
- **Standardized Response**:
  - Success: `{ success: true, provider: "openai", model, generationStatus: "completed", generatedQuestions, errorCode: null, userSafeMessage, requestId, durationMs, usage }`.
  - Failure: `{ success: false, provider: "openai", model, generationStatus: "failed", generatedQuestions: [], errorCode, userSafeMessage, requestId, durationMs, usage }`.
- **Error Classification (`AI_ERROR_CODES`)**: `AI_INVALID_PROMPT`, `AI_NOT_CONFIGURED`, `AI_API_KEY_INVALID`, `AI_RATE_LIMITED`, `AI_TIMEOUT`, `AI_PROVIDER_UNAVAILABLE`, `AI_EMPTY_RESPONSE`, `AI_MALFORMED_JSON`, `AI_INVALID_QUESTION_SCHEMA`, `AI_RETRY_EXHAUSTED`.
- **Bounded Retries**: Up to 2 bounded retries with exponential backoff ONLY for transient codes (`AI_TIMEOUT`, `AI_RATE_LIMITED`, `AI_PROVIDER_UNAVAILABLE`), never retrying invalid API keys or schema/JSON errors.
- **No Answer Fabrication**: `validateQuestionStructure` rejects any question where `correctCount !== 1`.
- **Monitoring**: Logs `requestId`, `provider`, `model`, `generationStatus`, `errorCode`, `durationMs`, `usage`, `actorId`, and `tenantId` (never logging API keys or raw prompts) + `recordAuditLog`.

---

## 3. Human Review Workflow & Frontend UI

- [exam.model.js](file:///d:/Ravi/Radhe/thespotcampusfinal/server/src/modules/exam/exam.model.js), [exam.controller.js](file:///d:/Ravi/Radhe/thespotcampusfinal/server/src/modules/exam/exam.controller.js), [exam.route.js](file:///d:/Ravi/Radhe/thespotcampusfinal/server/src/modules/exam/exam.route.js):
  - `createExamFromJD` creates exams in `EXAM_STATUS.DRAFT` with `ai_review_required: true` and every AI question marked `review_status: "PENDING_REVIEW"`. On AI failure, returns `400`/`429`/`502` with `generatedQuestions: []` and saves nothing.
  - `PATCH /api/exam/:id/review-ai-questions` (`reviewGeneratedExamQuestions`) allows authorized reviewers to approve/reject questions and publish only once no `PENDING_REVIEW` active questions remain.
- [AiMcqGeneratorPanel.jsx](file:///d:/Ravi/Radhe/thespotcampusfinal/client/src/common/components/AiMcqGeneratorPanel.jsx): Displays loading, `Draft — Pending Human Review` success, or safe failure alert with `Retry AI Generation` and `Create Questions Manually`.
