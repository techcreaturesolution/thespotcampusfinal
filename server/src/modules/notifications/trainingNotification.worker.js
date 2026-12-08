import { processDueTrainingReminders } from "../training/trainingNotification.service.js";

let workerTimer = null;
let isRunning = false;

export async function runTrainingNotificationWorkerTick() {
  if (isRunning) return null;
  isRunning = true;
  try {
    return await processDueTrainingReminders(new Date());
  } catch (err) {
    console.error("[TrainingNotificationWorker] Tick failed:", err.message);
    return null;
  } finally {
    isRunning = false;
  }
}

export function startTrainingNotificationWorker({ intervalMs = 60000 } = {}) {
  if (workerTimer) return workerTimer;
  workerTimer = setInterval(() => {
    void runTrainingNotificationWorkerTick();
  }, intervalMs);
  if (typeof workerTimer.unref === "function") {
    workerTimer.unref();
  }
  return workerTimer;
}

export function stopTrainingNotificationWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}
