import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import { zonedDateTimeToUtcDate } from "../src/utils/calendarIcs.js";
import {
  cancelDriveCalendarEvent,
  exportDriveCalendarIcs,
  getDriveCalendarEvents,
  listCalendarFeed,
  syncPlacementDriveCalendar,
  updateDriveCalendarEvent,
} from "../src/modules/placementDrive/placementDrive.service.js";
import {
  cancelDriveCalendarEventHandler,
  exportDriveCalendarIcsHandler,
  getDriveCalendarEventsHandler,
  listCalendarFeedHandler,
  syncPlacementDriveCalendarHandler,
  updateDriveCalendarEventHandler,
} from "../src/modules/placementDrive/placementDrive.controller.js";
import { PLACEMENT_DRIVE_MODES, PLACEMENT_DRIVE_STATUS, PLACEMENT_DRIVE_TYPES } from "../src/utils/constants.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveFindOne = PlacementDrive.findOne;
const origDriveFind = PlacementDrive.find;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.find = origDriveFind;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  tbl_audit_log.create = origAuditCreate;
});

function chainLean(value) {
  return {
    populate() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    lean: async () => value,
  };
}

describe("S5-11 Drive Calendar Integration — Sync, Timezone, Reschedule, ICS, RBAC & Isolation", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const stageId = new mongoose.Types.ObjectId();
  const stuRegistered = new mongoose.Types.ObjectId();
  const stuUnregistered = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(actorId), role: "TPO", instituteId: String(instA) };
  const stuRegActor = { userId: String(stuRegistered), role: "Student", instituteId: String(instA) };
  const stuUnregActor = { userId: String(stuUnregistered), role: "Student", instituteId: String(instA) };

  const virtualDrive = {
    _id: driveId,
    institute_id: instA,
    company_id: { _id: companyId, company_name: "Acme Tech" },
    name: "Acme Virtual Drive",
    description: "Remote technical hiring drive",
    drive_type: PLACEMENT_DRIVE_TYPES.VIRTUAL,
    mode: PLACEMENT_DRIVE_MODES.VIRTUAL,
    status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
    start_date: new Date("2026-12-15T00:00:00Z"),
    end_date: new Date("2026-12-15T00:00:00Z"),
    start_time: "09:30",
    end_time: "17:00",
    timezone: "Asia/Kolkata",
    virtual_platform: "Google Meet",
    meeting_link: "https://meet.google.com/acme-secret",
    registration_deadline: new Date("2026-12-12T00:00:00Z"),
    recruitment_stages: [
      {
        stage_id: stageId,
        name: "Technical Interview",
        key: "TECHNICAL_INTERVIEW",
        type: "TECHNICAL_INTERVIEW",
        order: 1,
        active: true,
        scheduled_start_at: new Date("2026-12-15T06:00:00Z"),
        scheduled_end_at: new Date("2026-12-15T08:00:00Z"),
      },
    ],
    registrations: [{ student_id: stuRegistered, status: "REGISTERED" }],
    calendar_events: [],
    is_deleted: false,
  };

  it("converts Asia/Kolkata wall clock to exact UTC instant without off-by-one-day bug", () => {
    // 2026-12-15 00:30 IST (+05:30) == 2026-12-14 19:00 UTC
    const utc = zonedDateTimeToUtcDate("2026-12-15", "00:30", "Asia/Kolkata");
    assert.equal(utc.toISOString(), "2026-12-14T19:00:00.000Z");
  });

  it("syncs drive + deadline + scheduled stage idempotently and updates/cancels events cleanly", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    PlacementDrive.findOne = () => chainLean(virtualDrive);
    let storedEvents = [];
    PlacementDrive.findOneAndUpdate = async (_f, update) => {
      storedEvents = update.$set.calendar_events;
      return { ...virtualDrive, calendar_events: storedEvents };
    };

    const syncRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await syncPlacementDriveCalendarHandler({ params: { id: String(driveId) }, user: tpoActor }, syncRes);
    assert.equal(syncRes.statusCode, 200);
    // 1 primary + 1 registration deadline + 1 scheduled stage
    assert.equal(syncRes.body.events.length, 3);
    assert.equal(syncRes.body.events[0].status, "SCHEDULED");
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_CALENDAR_SYNCED");

    // Idempotent retry preserves event_id & ics_uid and marks UPDATED
    const firstPrimaryId = storedEvents[0].event_id;
    const firstPrimaryUid = storedEvents[0].ics_uid;
    PlacementDrive.findOne = () => chainLean({ ...virtualDrive, calendar_events: storedEvents });
    const resync = await syncPlacementDriveCalendar(String(driveId), tpoActor);
    assert.equal(resync.events.length, 3);
    assert.equal(resync.events[0].event_id, String(firstPrimaryId));
    assert.equal(resync.events[0].ics_uid, firstPrimaryUid);
    assert.equal(resync.events[0].status, "UPDATED");

    // Updating individual calendar event validates start_at < end_at
    await assert.rejects(
      () =>
        updateDriveCalendarEvent(
          String(driveId),
          String(firstPrimaryId),
          { start_at: "2026-12-15T12:00:00Z", end_at: "2026-12-15T10:00:00Z" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError,
    );

    const updRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await updateDriveCalendarEventHandler(
      {
        params: { id: String(driveId), eventId: String(firstPrimaryId) },
        user: tpoActor,
        body: { title: "Acme Rescheduled Drive" },
      },
      updRes,
    );
    assert.equal(updRes.statusCode, 200);
    assert.equal(updRes.body.event.title, "Acme Rescheduled Drive");

    // Cancel event
    const cancelRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await cancelDriveCalendarEventHandler(
      { params: { id: String(driveId), eventId: String(firstPrimaryId) }, user: tpoActor },
      cancelRes,
    );
    assert.equal(cancelRes.statusCode, 200);
    assert.equal(cancelRes.body.event.status, "CANCELLED");
  });

  it("enforces student virtual link privacy, ICS export, RBAC, and institute isolation", async () => {
    PlacementDrive.findOne = () => chainLean(virtualDrive);
    PlacementDrive.find = () => chainLean([virtualDrive]);

    // Unregistered student sees event schedule WITHOUT private meeting_url
    const unregRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await getDriveCalendarEventsHandler({ params: { id: String(driveId) }, user: stuUnregActor }, unregRes);
    assert.equal(unregRes.statusCode, 200);
    assert.equal(unregRes.body.events[0].meeting_url, "");

    // Registered student sees authorized meeting_url
    const regEvents = await getDriveCalendarEvents(String(driveId), stuRegActor);
    assert.equal(regEvents.events[0].meeting_url, "https://meet.google.com/acme-secret");

    // Feed endpoint returns sorted events
    const feedRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await listCalendarFeedHandler({ user: stuRegActor, query: {} }, feedRes);
    assert.equal(feedRes.statusCode, 200);
    assert.equal(feedRes.body.total, 3);

    // ICS export generates valid RFC 5545 VCALENDAR/VEVENT and strips URL for unregistered student
    const unregIcs = await exportDriveCalendarIcs(String(driveId), stuUnregActor);
    assert.match(unregIcs, /BEGIN:VCALENDAR/);
    assert.match(unregIcs, /BEGIN:VEVENT/);
    assert.doesNotMatch(unregIcs, /acme-secret/);

    const icsRes = {
      headers: {},
      statusCode: null,
      body: null,
      setHeader(k, v) {
        this.headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      send(payload) {
        this.body = payload;
        return this;
      },
    };
    await exportDriveCalendarIcsHandler({ params: { id: String(driveId) }, user: stuRegActor }, icsRes);
    assert.equal(icsRes.statusCode, 200);
    assert.match(icsRes.headers["Content-Type"], /text\/calendar/);
    assert.match(icsRes.body, /acme-secret/);

    // Student cannot sync or cancel calendar events
    await assert.rejects(
      () => syncPlacementDriveCalendar(String(driveId), stuRegActor),
      (err) => err instanceof UnauthorizedError,
    );
    await assert.rejects(
      () => cancelDriveCalendarEvent(String(driveId), String(new mongoose.Types.ObjectId()), stuRegActor),
      (err) => err instanceof UnauthorizedError,
    );

    // Cross-institute isolation
    PlacementDrive.findOne = () => chainLean(null);
    await assert.rejects(
      () =>
        getDriveCalendarEvents(String(driveId), {
          userId: String(actorId),
          role: "TPO",
          instituteId: String(instB),
        }),
      (err) => err instanceof NotFoundError,
    );

    // Non-admin feed without instituteId blocked
    await assert.rejects(
      () => listCalendarFeed({ userId: String(actorId), role: "TPO" }),
      (err) => err instanceof UnauthorizedError,
    );
  });
});
