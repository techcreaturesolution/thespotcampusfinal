import { processDueTestNotificationJobs } from "./testSchedulingNotification.service.js";

let workerTimer = null;
let isRunning = false;

export async function runTestNotificationWorkerTick() {
  if (isRunning) return null;
  isRunning = true;
  try {
    return await processDueTestNotificationJobs(new Date());
  } catch (err) {
    console.error("[TestNotificationWorker] Tick failed:", err.message);
    return null;
  } finally {
    isRunning = false;
  }
}

export function startTestNotificationWorker({ intervalMs = 60000 } = {}) {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    void runTestNotificationWorkerTick();
  }, intervalMs);
  if (typeof workerTimer.unref === "function") {
    workerTimer.unref();
  }
  return workerTimer;
}

export function stopTestNotificationWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
