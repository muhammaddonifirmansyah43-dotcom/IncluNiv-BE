import test from "node:test";
import assert from "node:assert/strict";

import {
  createOutboxEventOnce,
  claimOutboxEvents,
  completeOutboxEvent,
  failOutboxEvent,
  OutboxPersistenceError,
  validateNotifications,
} from "./outbox.persistence";

test("createOutboxEventOnce menolak eventId kosong", async () => {
  await assert.rejects(
    () =>
      createOutboxEventOnce({
        eventId: "",
        eventType: "TEST_EVENT",
        payload: {},
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("createOutboxEventOnce menolak scheduledAt tidak valid", async () => {
  await assert.rejects(
    () =>
      createOutboxEventOnce({
        eventId: "TEST-001",
        eventType: "TEST_EVENT",
        payload: {},
        scheduledAt: new Date("invalid"),
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("claimOutboxEvents menolak limit nol", async () => {
  await assert.rejects(
    () =>
      claimOutboxEvents({
        limit: 0,
        lockDurationMs: 5000,
        maxAttempts: 5,
        eventTypes: ["PERMISSION_SUBMITTED"],
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("claimOutboxEvents menolak lock duration negatif", async () => {
  await assert.rejects(
    () =>
      claimOutboxEvents({
        limit: 5,
        lockDurationMs: -1000,
        maxAttempts: 5,
        eventTypes: ["PERMISSION_SUBMITTED"],
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("completeOutboxEvent menolak eventId kosong", async () => {
  await assert.rejects(
    () =>
      completeOutboxEvent({
        eventId: "",
        claimToken: "test-token",
        notifications: [],
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("failOutboxEvent menolak errorCode kosong", async () => {
  await assert.rejects(
    () =>
      failOutboxEvent({
        eventId: "TEST-001",
        claimToken: "test-token",
        decision: { action: "FAILED" },
        errorCode: "",
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("failOutboxEvent menolak nextRetryAt yang sudah lewat", async () => {
  await assert.rejects(
    () =>
      failOutboxEvent({
        eventId: "TEST-001",
        claimToken: "test-token",
        decision: {
          action: "RETRY",
          nextRetryAt: new Date(0),
        },
        errorCode: "TEMPORARY_ERROR",
        now: new Date(1000),
      }),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_OUTBOX_INPUT"
  );
});

test("SCHEDULE_CHANGE_REQUESTED boleh diselesaikan tanpa Notification", () => {
  assert.doesNotThrow(() =>
    validateNotifications("SCHEDULE_CHANGE_REQUESTED", [])
  );
});

test("REPLACEMENT_STARTED tetap boleh diselesaikan tanpa Notification", () => {
  assert.doesNotThrow(() =>
    validateNotifications("REPLACEMENT_STARTED", [])
  );
});

test("SCHEDULE_CHANGE_REQUESTED menolak Notification pengguna", () => {
  assert.throws(
    () =>
      validateNotifications("SCHEDULE_CHANGE_REQUESTED", [
        {
          userId: 1,
          title: "Jadwal berubah",
          body: "Ada perubahan jadwal.",
        },
      ]),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "INVALID_NOTIFICATION"
  );
});

test("Event notifikasi pengguna tetap wajib memiliki Notification", () => {
  assert.throws(
    () => validateNotifications("ASSIGNMENT_ASSIGNED", []),
    (error: unknown) =>
      error instanceof OutboxPersistenceError &&
      error.code === "EMPTY_NOTIFICATIONS_NOT_ALLOWED"
  );
});
