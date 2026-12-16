import test from "node:test";
import assert from "node:assert/strict";

import {
  runNotificationWorker,
  NOTIFICATION_WORKER_EVENT_TYPES,
} from "./notification.worker";

import type {
  NotificationClaimedOutboxEvent,
  NotificationWorkerPersistence,
  NotificationCompleteResult,
  NotificationFailResult,
} from "./notification.worker";

// ==========================================================
// FIXTURES
// ==========================================================

const baseDate = new Date("2026-12-15T10:00:00.000Z");

const assignmentPayload = {
  assignmentId: 101,
  recipients: [
    {
      userId: 12,
      templateKey: "ASSIGNMENT_ASSIGNED_STUDENT",
      data: { mentorName: "Doni" },
    },
    {
      userId: 10,
      templateKey: "ASSIGNMENT_ASSIGNED_MENTOR",
      data: { studentName: "Naura" },
    },
  ],
};

function createEvent(
  overrides: Partial<NotificationClaimedOutboxEvent> = {}
): NotificationClaimedOutboxEvent {
  return {
    id: "internal-outbox-uuid",
    eventId: "ASSIGNMENT_ASSIGNED:101",
    eventType: "ASSIGNMENT_ASSIGNED",
    payload: assignmentPayload,
    claimToken: "claim-token-123",
    attemptCount: 1,
    claimUntil: new Date("2026-12-15T10:05:00.000Z"),
    scheduledAt: null,
    ...overrides,
  };
}

type ClaimInput = Parameters<
  NotificationWorkerPersistence["claimOutboxEvents"]
>[0];

type CompleteInput = Parameters<
  NotificationWorkerPersistence["completeOutboxEvent"]
>[0];

type FailInput = Parameters<
  NotificationWorkerPersistence["failOutboxEvent"]
>[0];

interface HarnessOptions {
  event?: NotificationClaimedOutboxEvent;
  completeResult?: NotificationCompleteResult;
  completeError?: unknown;
  failResult?: NotificationFailResult;
  failError?: unknown;
}

function createHarness(options: HarnessOptions = {}) {
  const event = options.event ?? createEvent();

  const calls: {
    claimInputs: ClaimInput[];
    completeInputs: CompleteInput[];
    failInputs: FailInput[];
  } = {
    claimInputs: [],
    completeInputs: [],
    failInputs: [],
  };

  const persistence: NotificationWorkerPersistence = {
    claimOutboxEvents: async (input) => {
      calls.claimInputs.push(input);
      return [event];
    },

    completeOutboxEvent: async (input) => {
      calls.completeInputs.push(input);

      if (options.completeError !== undefined) {
        throw options.completeError;
      }

      return options.completeResult ?? {
        outcome: "COMPLETED",
      };
    },

    failOutboxEvent: async (input) => {
      calls.failInputs.push(input);

      if (options.failError !== undefined) {
        throw options.failError;
      }

      if (options.failResult) {
        return options.failResult;
      }

      return input.decision.action === "RETRY"
        ? {
            outcome: "RETRY_SCHEDULED",
            nextRetryAt: input.decision.nextRetryAt,
          }
        : {
            outcome: "FAILED",
          };
    },
  };

  return { persistence, calls };
}

// ==========================================================
// CLAIM TESTS
// ==========================================================

test("Worker melakukan claim dengan filter event Notification", async () => {
  const { persistence, calls } = createHarness();

  await runNotificationWorker(persistence, {
    limit: 10,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(calls.claimInputs.length, 1);

  assert.deepEqual(calls.claimInputs[0], {
    limit: 10,
    lockDurationMs: 30_000,
    maxAttempts: 5,
    eventTypes: NOTIFICATION_WORKER_EVENT_TYPES,
    now: baseDate,
  });

  assert.ok(
    !calls.claimInputs[0].eventTypes.includes(
      "SCHEDULE_CHANGE_REQUESTED" as never
    )
  );
});

test("Worker mengembalikan hasil kosong ketika tidak ada event", async () => {
  const calls: ClaimInput[] = [];

  const persistence: NotificationWorkerPersistence = {
    claimOutboxEvents: async (input) => {
      calls.push(input);
      return [];
    },
    completeOutboxEvent: async () => ({
      outcome: "COMPLETED",
    }),
    failOutboxEvent: async () => ({
      outcome: "FAILED",
    }),
  };

  const result = await runNotificationWorker(persistence, {
    limit: 10,
    lockDurationMs: 30_000,
  });

  assert.equal(result.claimed, 0);
  assert.equal(result.completed, 0);
  assert.deepEqual(result.events, []);
});

// ==========================================================
// DISPATCH AND COMPLETE TESTS
// ==========================================================

test("Worker memvalidasi, dispatch, dan menyelesaikan event valid", async () => {
  const { persistence, calls } = createHarness();

  const result = await runNotificationWorker(persistence, {
    limit: 10,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.claimed, 1);
  assert.equal(result.completed, 1);
  assert.equal(calls.completeInputs.length, 1);
  assert.equal(calls.failInputs.length, 0);

  const completeInput = calls.completeInputs[0];

  assert.equal(
    completeInput.eventId,
    "ASSIGNMENT_ASSIGNED:101"
  );

  assert.equal(
    completeInput.claimToken,
    "claim-token-123"
  );

  assert.equal(completeInput.notifications.length, 2);

  assert.deepEqual(
    completeInput.notifications.map((item) => item.userId),
    [12, 10]
  );

  assert.equal(
    completeInput.notifications[0].referenceId,
    101
  );

  assert.equal(
    completeInput.notifications[0].body.includes("Doni"),
    true
  );
});

test("Worker menggunakan eventId bisnis, bukan UUID internal Outbox", async () => {
  const { persistence, calls } = createHarness({
    event: createEvent({
      id: "database-uuid-123",
      eventId: "BUSINESS-EVENT-123",
    }),
  });

  await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
  });

  assert.equal(
    calls.completeInputs[0].eventId,
    "BUSINESS-EVENT-123"
  );

  assert.notEqual(
    calls.completeInputs[0].eventId,
    "database-uuid-123"
  );
});

test("REPLACEMENT_STARTED diselesaikan tanpa Notification", async () => {
  const { persistence, calls } = createHarness({
    event: createEvent({
      eventId: "REPLACEMENT_STARTED:101",
      eventType: "REPLACEMENT_STARTED",
      payload: {},
    }),
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
  });

  assert.equal(result.completed, 1);
  assert.equal(calls.completeInputs.length, 1);
  assert.deepEqual(
    calls.completeInputs[0].notifications,
    []
  );
});

// ==========================================================
// PERMANENT FAILURE TESTS
// ==========================================================

test("Payload tidak valid menghasilkan FAILED tanpa retry", async () => {
  const { persistence, calls } = createHarness({
    event: createEvent({
      payload: {
        assignmentId: 0,
        recipients: [],
      },
    }),
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.failed, 1);
  assert.equal(result.retryScheduled, 0);
  assert.equal(calls.failInputs.length, 1);
  assert.equal(calls.completeInputs.length, 0);

  assert.deepEqual(
    calls.failInputs[0].decision,
    { action: "FAILED" }
  );

  assert.equal(
    calls.failInputs[0].errorCode,
    "INVALID_NOTIFICATION_PAYLOAD"
  );
});

test("UNKNOWN tidak dijadwalkan retry otomatis", async () => {
  const { persistence, calls } = createHarness({
    completeError: {
      code: "UNRECOGNIZED_PERSISTENCE_ERROR",
    },
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.failed, 1);
  assert.equal(result.retryScheduled, 0);

  assert.deepEqual(
    calls.failInputs[0].decision,
    { action: "FAILED" }
  );

  assert.equal(
    calls.failInputs[0].errorCode,
    "UNRECOGNIZED_PERSISTENCE_ERROR"
  );
});


// ==========================================================
// TRANSIENT RETRY TESTS
// ==========================================================

test("Error TRANSIENT menjadwalkan retry berdasarkan Retry Policy", async () => {
  const { persistence, calls } = createHarness({
    completeError: {
      code: "ECONNRESET",
      message: "Connection reset",
    },
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.retryScheduled, 1);
  assert.equal(result.failed, 0);

  assert.deepEqual(
    calls.failInputs[0].decision,
    {
      action: "RETRY",
      nextRetryAt: new Date(
        "2026-12-15T10:01:00.000Z"
      ),
    }
  );

  assert.equal(
    calls.failInputs[0].errorCode,
    "ECONNRESET"
  );
});

test("Percobaan kelima yang gagal langsung menghasilkan FAILED", async () => {
  const { persistence, calls } = createHarness({
    event: createEvent({
      attemptCount: 5,
    }),
    completeError: {
      code: "ECONNRESET",
    },
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.failed, 1);
  assert.equal(result.retryScheduled, 0);

  assert.deepEqual(
    calls.failInputs[0].decision,
    { action: "FAILED" }
  );
});

test("Attempt count tidak valid tidak menyebabkan retry tanpa batas", async () => {
  const { persistence, calls } = createHarness({
    event: createEvent({
      attemptCount: 0,
    }),
    completeError: {
      code: "ECONNRESET",
    },
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.failed, 1);

  assert.deepEqual(
    calls.failInputs[0].decision,
    { action: "FAILED" }
  );

  assert.equal(
    calls.failInputs[0].errorCode,
    "INVALID_NOTIFICATION_ATTEMPT_COUNT"
  );
});

// ==========================================================
// PERSISTENCE OUTCOME TESTS
// ==========================================================

test("Worker menangani CLAIM_LOST ketika menyelesaikan event", async () => {
  const { persistence } = createHarness({
    completeResult: {
      outcome: "CLAIM_LOST",
    },
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
  });

  assert.equal(result.claimLost, 1);
  assert.equal(result.completed, 0);
});

test("Worker menangani hasil CANCELLED dari Persistence", async () => {
  const { persistence } = createHarness({
    completeResult: {
      outcome: "CANCELLED",
      reason: "ASSIGNMENT_NOT_ELIGIBLE",
    },
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
  });

  assert.equal(result.cancelled, 1);

  assert.deepEqual(result.events[0], {
    eventId: "ASSIGNMENT_ASSIGNED:101",
    outcome: "CANCELLED",
    reason: "ASSIGNMENT_NOT_ELIGIBLE",
  });
});

test("Worker melaporkan error jika Persistence gagal menyimpan keputusan retry", async () => {
  const { persistence } = createHarness({
    completeError: {
      code: "INVALID_NOTIFICATION_PAYLOAD",
    },
    failError: new Error("Database unavailable"),
  });

  const result = await runNotificationWorker(persistence, {
    limit: 5,
    lockDurationMs: 30_000,
    now: baseDate,
  });

  assert.equal(result.persistenceErrors, 1);

  assert.deepEqual(result.events[0], {
    eventId: "ASSIGNMENT_ASSIGNED:101",
    outcome: "PERSISTENCE_ERROR",
    phase: "FAIL",
  });
});

test("Worker tidak memproses event lain setelah claim kosong", async () => {
  const { persistence, calls } = createHarness();

  const result = await runNotificationWorker(persistence, {
    limit: 1,
    lockDurationMs: 30_000,
  });

  assert.equal(result.claimed, 1);
  assert.equal(calls.completeInputs.length, 1);
});

// ==========================================================
// INPUT VALIDATION
// ==========================================================

test("Worker menolak limit yang tidak valid sebelum claim", async () => {
  const { persistence, calls } = createHarness();

  await assert.rejects(
    () =>
      runNotificationWorker(persistence, {
        limit: 0,
        lockDurationMs: 30_000,
      }),
    RangeError
  );

  assert.equal(calls.claimInputs.length, 0);
});

test("Worker menolak lockDurationMs yang tidak valid", async () => {
  const { persistence, calls } = createHarness();

  await assert.rejects(
    () =>
      runNotificationWorker(persistence, {
        limit: 5,
        lockDurationMs: -1,
      }),
    RangeError
  );

  assert.equal(calls.claimInputs.length, 0);
});
