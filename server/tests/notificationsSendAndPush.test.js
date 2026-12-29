import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

const Notification = (await import("../src/modules/notifications/notification.model.js")).default;
const { sendCustomNotification } = await import("../src/modules/notifications/notification.service.js");

test("sendCustomNotification dispatches IN_APP, PUSH via Socket.IO, and supports SMS/WHATSAPP", async () => {
  const recipientId = new mongoose.Types.ObjectId().toString();
  const instId = new mongoose.Types.ObjectId().toString();
  const emitted = [];

  const mockIo = {
    to: (room) => ({
      emit: (event, payload) => {
        emitted.push({ room, event, payload });
      },
    }),
  };

  let createdDoc = null;
  const origCreate = Notification.create;
  Notification.create = async (doc) => {
    createdDoc = { ...doc, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
    return createdDoc;
  };

  try {
    const result = await sendCustomNotification(
      {
        title: "Placement Drive Alert",
        message: "Registration closes tonight.",
        category: "DRIVE",
        priority: "HIGH",
        recipient_ids: [recipientId],
        channels: ["IN_APP", "PUSH", "SMS", "WHATSAPP"],
      },
      { userId: new mongoose.Types.ObjectId().toString(), role: "Admin", instituteId: instId },
      { io: mockIo },
    );

    assert.equal(result.sent, 1);
    assert.equal(result.push_dispatched, 1);
    assert.deepEqual(result.channels, ["IN_APP", "PUSH", "SMS", "WHATSAPP"]);
    assert.equal(String(createdDoc.recipient_id), recipientId);
    assert.equal(createdDoc.event_type, "CUSTOM_ANNOUNCEMENT");
    assert.equal(createdDoc.channel, "IN_APP");
    assert.deepEqual(createdDoc.metadata?.channels, ["IN_APP", "PUSH", "SMS", "WHATSAPP"]);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].room, `user-${recipientId}`);
    assert.equal(emitted[0].event, "notification:new");
    assert.equal(emitted[0].payload.title, "Placement Drive Alert");
  } finally {
    Notification.create = origCreate;
  }
});

test("sendCustomNotification rejects missing title or message", async () => {
  await assert.rejects(
    () =>
      sendCustomNotification(
        { title: "", message: "" },
        { userId: new mongoose.Types.ObjectId().toString(), role: "Admin" },
      ),
    /title and message are required/,
  );
});
