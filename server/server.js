import "./src/config/env.js";
import "express-async-errors";

import mongoose from "mongoose";
import { connectToMongoDB } from "./src/config/db.js";
import { server, io } from "./src/app.js";
import {
  startReminderWorker,
  stopReminderWorker,
} from "./src/modules/companyReminders/reminderNotification.worker.js";
import {
  startTestNotificationWorker,
  stopTestNotificationWorker,
} from "./src/modules/notifications/testNotification.worker.js";
import {
  startTrainingNotificationWorker,
  stopTrainingNotificationWorker,
} from "./src/modules/notifications/trainingNotification.worker.js";
import {
  startAttemptExpiryWorker,
  stopAttemptExpiryWorker,
} from "./src/modules/preparation/mocktest/attemptExpiry.worker.js";

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('🔄 Received SIGINT. Graceful shutdown...');
  try {
    stopReminderWorker();
    stopTestNotificationWorker();
    stopTrainingNotificationWorker();
    stopAttemptExpiryWorker();
    await mongoose.connection.close();
    console.log('✅ MongoDB connection closed');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error during shutdown:', error.message);
    process.exit(1);
  }
});

const port = process.env.PORT || 5000;

try {
  await connectToMongoDB();

  server.listen(port, () => {
    startReminderWorker({ intervalMs: 60000, deps: { io } });
    startTestNotificationWorker({ intervalMs: 60000 });
    startTrainingNotificationWorker({ intervalMs: Number(process.env.TRAINING_REMINDER_INTERVAL_MS || 60000) });
    startAttemptExpiryWorker({ intervalMs: 30000 });
    console.log(`\n🚀 Server running on http://localhost:${port}`);
  });
} catch (error) {
  console.error('🔴 Server startup failed:', error.message);
  process.exit(1);
}
