import TestAttempt from "./testattempt.model.js";
import { finalizeMockTestAttempt } from "./mocktest.controller.js";

let workerTimer = null;
let isRunning = false;

export async function processExpiredMockTestAttempts({ now = new Date(), limit = 50 } = {}) {
  const expiredAttempts = await TestAttempt.find({
    status: "in_progress",
    expires_at: { $ne: null, $lte: now },
  })
    .limit(limit);

  let finalized = 0;
  let skipped = 0;
  let failed = 0;

  for (const attempt of expiredAttempts) {
    try {
      const result = await finalizeMockTestAttempt({
        attempt,
        submissionReason: "auto_worker",
        now,
      });
      if (result.finalized) finalized += 1;
      else skipped += 1;
    } catch (err) {
      failed += 1;
      console.error("[AttemptExpiryWorker] Failed to auto-submit attempt:", attempt._id, err.message);
    }
  }

  return { scanned: expiredAttempts.length, finalized, skipped, failed };
}

export function startAttemptExpiryWorker({ intervalMs = 30000 } = {}) {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      await processExpiredMockTestAttempts();
    } catch (err) {
      console.error("[AttemptExpiryWorker] Tick error:", err.message);
    } finally {
      isRunning = false;
    }
  }, intervalMs);

  if (typeof workerTimer.unref === "function") {
    workerTimer.unref();
  }
  return workerTimer;
}

export function stopAttemptExpiryWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
