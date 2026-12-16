import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  SCHEDULE_CHANGE_EVENT_TYPE,
  parseScheduleChangePayload,
  runScheduleChangeProcessor,
  type ClaimedScheduleChangeEvent,
  type ScheduleChangePersistence,
  type ScheduleChangeRequestedPayload,
  type ActivityConflictAssignmentCandidate,
  type CreateActivityConflictReplacementResult,
} from "../schedule-change.processor.js";

const testNow = new Date("2026-12-15T10:00:00.000Z");

const schedule = {
  id: 45,
  courseName: "Kegiatan Pendamping",
  dayOfWeek: 2,
  startTime: "09:00",
  endTime: "11:00",
  location: "Gedung A",
};

const validPayload: ScheduleChangeRequestedPayload = {
  scheduleChangeEventId: "SC:123e4567e89b12d3a456426614174000",
  mentorId: 12,
  classScheduleId: 45,
  action: "CREATED",
  before: null,
  after: schedule,
  changedAt: testNow.toISOString(),
};

const candidate: ActivityConflictAssignmentCandidate = {
  assignmentId: 101,
  mentorId: 12,
  startAt: new Date("2026-12-16T02:00:00.000Z"),
  endAt: new Date("2026-12-16T04:00:00.000Z"),
  status: "PENDING",
};

function createEvent(
  overrides: Partial<ClaimedScheduleChangeEvent> = {},
): ClaimedScheduleChangeEvent {
  return {
    id: "outbox-1",
    eventId: validPayload.scheduleChangeEventId,
    eventType: SCHEDULE_CHANGE_EVENT_TYPE,
    payload: validPayload,
    claimToken: "claim-token-1",
    attemptCount: 1,
    claimUntil: new Date("2026-12-15T10:01:00.000Z"),
    scheduledAt: null,
    nextRetryAt: null,
    ...overrides,
  };
}

function createReplacementResult(
  assignmentId: number,
  outcome: CreateActivityConflictReplacementResult["outcome"] = "CREATED",
): CreateActivityConflictReplacementResult {
  const triggerEventId =
    `ACTIVITY_CONFLICT:${validPayload.scheduleChangeEventId}:${assignmentId}`;

  switch (outcome) {
    case "CREATED":
      return {
        outcome,
        replacementProcessId: `replacement-${assignmentId}`,
        assignmentId,
        triggerEventId,
        nextRetryAt: null,
      };

    case "ALREADY_EXISTS":
      return {
        outcome,
        replacementProcessId: `replacement-${assignmentId}`,
        assignmentId,
        triggerEventId,
        nextRetryAt: null,
      };

    case "DEFERRED":
      return {
        outcome,
        replacementProcessId: `replacement-${assignmentId}`,
        assignmentId,
        triggerEventId,
        nextRetryAt: new Date("2026-12-15T10:05:00.000Z"),
      };

    case "SUPERSEDED":
      return {
        outcome,
        replacementProcessId: null,
        assignmentId,
        triggerEventId,
      };
  }
}

function createMockPersistence(
  overrides: Partial<ScheduleChangePersistence> = {},
): ScheduleChangePersistence {
  return {
    claimOutboxEvents: async () => [createEvent()],

    getActivityConflictAssignmentCandidates: async () => [
      candidate,
    ],

    createActivityConflictReplacementProcessOnce: async (input) =>
      createReplacementResult(input.assignmentId),

    completeOutboxEvent: async () => ({ outcome: "COMPLETED" }),

    failOutboxEvent: async () => ({
      outcome: "RETRY_SCHEDULED",
      nextRetryAt: new Date(testNow.getTime() + 60_000),
    }),

    ...overrides,
  };
}

describe("Schedule Change Payload", () => {
  it("menerima payload CREATED yang valid", () => {
    const parsed = parseScheduleChangePayload(validPayload);

    assert.equal(parsed.action, "CREATED");
    assert.equal(parsed.mentorId, 12);
    assert.equal(parsed.classScheduleId, 45);
    assert.equal(parsed.after?.dayOfWeek, 2);
    assert.equal(parsed.before, null);
  });

  it("menerima payload UPDATED dengan before dan after", () => {
    const payload = {
      ...validPayload,
      action: "UPDATED" as const,
      before: {
        ...schedule,
        startTime: "08:00",
      },
    };

    const parsed = parseScheduleChangePayload(payload);

    assert.equal(parsed.action, "UPDATED");
    assert.equal(parsed.before?.startTime, "08:00");
    assert.equal(parsed.after?.startTime, "09:00");
  });

  it("menerima payload DELETED tanpa after", () => {
    const payload = {
      ...validPayload,
      action: "DELETED" as const,
      before: schedule,
      after: null,
    };

    const parsed = parseScheduleChangePayload(payload);

    assert.equal(parsed.action, "DELETED");
    assert.equal(parsed.after, null);
    assert.notEqual(parsed.before, null);
  });

  it("menolak payload dengan rentang waktu tidak valid", () => {
    const payload = {
      ...validPayload,
      after: {
        ...schedule,
        startTime: "11:00",
        endTime: "09:00",
      },
    };

    assert.throws(
      () => parseScheduleChangePayload(payload),
      /rentang waktu yang tidak valid/,
    );
  });

  it("menolak payload dengan classScheduleId yang tidak sesuai", () => {
    const payload = {
      ...validPayload,
      after: {
        ...schedule,
        id: 99,
      },
    };

    assert.throws(
      () => parseScheduleChangePayload(payload),
      /tidak sesuai dengan classScheduleId/,
    );
  });
});

describe("Schedule Change Processor", () => {
  it("mengambil hanya event SCHEDULE_CHANGE_REQUESTED", async () => {
    let claimedEventTypes: string[] = [];
    let claimedLimit: number | undefined;

    const persistence = createMockPersistence({
      claimOutboxEvents: async (input) => {
        claimedEventTypes = input.eventTypes;
        claimedLimit = input.limit;
        return [];
      },
    });

    await runScheduleChangeProcessor(persistence, {
      now: testNow,
    });

    assert.deepEqual(
      claimedEventTypes,
      ["SCHEDULE_CHANGE_REQUESTED"],
    );
    assert.equal(claimedLimit, 1);
  });

  it("memproses kandidat dan menyelesaikan event CREATE", async () => {
    let candidateQueryCalled = false;
    let createCalled = false;
    let completeCalled = false;

    const persistence = createMockPersistence({
      getActivityConflictAssignmentCandidates: async (input) => {
        candidateQueryCalled = true;

        assert.equal(input.mentorId, 12);
        assert.equal(input.schedule.id, 45);

        return [candidate];
      },

      createActivityConflictReplacementProcessOnce: async (input) => {
        createCalled = true;

        assert.equal(input.assignmentId, 101);
        assert.equal(input.mentorId, 12);

        return createReplacementResult(input.assignmentId);
      },

      completeOutboxEvent: async (input) => {
        completeCalled = true;
        assert.equal(input.eventId, createEvent().eventId);
        assert.deepEqual(input.notifications, []);
        return { outcome: "COMPLETED" };
      },
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(candidateQueryCalled, true);
    assert.equal(createCalled, true);
    assert.equal(completeCalled, true);
    assert.equal(result.completedEvents, 1);
    assert.equal(result.created, 1);
    assert.equal(result.failedEvents, 0);
  });

  it("menyelesaikan event DELETE tanpa mencari kandidat", async () => {
    let candidateQueryCalled = false;
    let replacementCalled = false;
    let completeCalled = false;

    const deletedPayload = {
      ...validPayload,
      action: "DELETED" as const,
      before: schedule,
      after: null,
    };

    const persistence = createMockPersistence({
      claimOutboxEvents: async () => [
        createEvent({
          payload: deletedPayload,
        }),
      ],

      getActivityConflictAssignmentCandidates: async () => {
        candidateQueryCalled = true;
        return [];
      },

      createActivityConflictReplacementProcessOnce: async () => {
        replacementCalled = true;
        return createReplacementResult(101);
      },

      completeOutboxEvent: async () => {
        completeCalled = true;
        return { outcome: "COMPLETED" };
      },
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(candidateQueryCalled, false);
    assert.equal(replacementCalled, false);
    assert.equal(completeCalled, true);
    assert.equal(result.deletedEvents, 1);
    assert.equal(result.completedEvents, 1);
  });

  it("menghitung CREATED, ALREADY_EXISTS, DEFERRED, dan SUPERSEDED", async () => {
    const candidates = [101, 102, 103, 104].map((id) => ({
      ...candidate,
      assignmentId: id,
    }));

    const outcomes: Record<
      number,
      CreateActivityConflictReplacementResult["outcome"]
    > = {
      101: "CREATED",
      102: "ALREADY_EXISTS",
      103: "DEFERRED",
      104: "SUPERSEDED",
    };

    const persistence = createMockPersistence({
      getActivityConflictAssignmentCandidates: async () =>
        candidates,

      createActivityConflictReplacementProcessOnce: async (input) =>
        createReplacementResult(
          input.assignmentId,
          outcomes[input.assignmentId],
        ),
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(result.candidates, 4);
    assert.equal(result.created, 1);
    assert.equal(result.alreadyExists, 1);
    assert.equal(result.deferred, 1);
    assert.equal(result.superseded, 1);
    assert.equal(result.completedEvents, 1);
    assert.equal(result.failedEvents, 0);
  });

  it("menyelesaikan event ketika tidak ada Assignment kandidat", async () => {
    let completeCalled = false;

    const persistence = createMockPersistence({
      getActivityConflictAssignmentCandidates: async () => [],
      completeOutboxEvent: async () => {
        completeCalled = true;
        return { outcome: "COMPLETED" };
      },
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(result.candidates, 0);
    assert.equal(result.completedEvents, 1);
    assert.equal(completeCalled, true);
  });

  it("menjadwalkan retry jika pembuatan ReplacementProcess gagal", async () => {
    const failures: Parameters<
      ScheduleChangePersistence["failOutboxEvent"]
    >[0][] = [];

    const persistence = createMockPersistence({
      createActivityConflictReplacementProcessOnce: async () => {
        throw new Error("Persistence temporarily unavailable");
      },

      failOutboxEvent: async (input) => {
        failures.push(input);
        return {
          outcome: "RETRY_SCHEDULED",
          nextRetryAt: new Date(testNow.getTime() + 30_000),
        };
      },
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      {
        now: testNow,
        retryIntervalMs: 30_000,
        maxAttempts: 5,
      },
    );

    assert.equal(result.retriedEvents, 1);
    assert.equal(result.failedEvents, 0);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].decision.action, "RETRY");

    if (failures[0].decision.action === "RETRY") {
      assert.equal(
        failures[0].decision.nextRetryAt.getTime(),
        testNow.getTime() + 30_000,
      );
    }
  });

  it("menandai payload tidak valid sebagai FAILED", async () => {
    const failures: Parameters<
      ScheduleChangePersistence["failOutboxEvent"]
    >[0][] = [];

    const invalidPayload = {
      ...validPayload,
      action: "UNKNOWN",
    };

    const persistence = createMockPersistence({
      claimOutboxEvents: async () => [
        createEvent({
          payload: invalidPayload,
        }),
      ],

      failOutboxEvent: async (input) => {
        failures.push(input);
        return { outcome: "FAILED" };
      },
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(result.failedEvents, 1);
    assert.equal(result.retriedEvents, 0);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].decision.action, "FAILED");
    assert.equal(
      failures[0].errorCode,
      "INVALID_SCHEDULE_CHANGE_EVENT",
    );
  });

  it("menolak kandidat Assignment duplikat", async () => {
    let replacementCalls = 0;

    const persistence = createMockPersistence({
      getActivityConflictAssignmentCandidates: async () => [
        candidate,
        candidate,
      ],

      createActivityConflictReplacementProcessOnce: async (input) => {
        replacementCalls++;
        return createReplacementResult(input.assignmentId);
      },
    });

    const result = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(replacementCalls, 1);
    assert.equal(result.retriedEvents, 1);
    assert.equal(result.completedEvents, 0);
  });

  it("melanjutkan partial processing tanpa membuat ReplacementProcess duplikat saat retry", async () => {
    let claimCount = 0;
    let firstAssignmentCalls = 0;
    let secondAssignmentCalls = 0;
    let retryCalls = 0;
    let completeCalls = 0;

    const candidates = [
      { ...candidate, assignmentId: 101 },
      { ...candidate, assignmentId: 102 },
    ];

    const persistence = createMockPersistence({
      claimOutboxEvents: async (input) => {
        claimCount++;
        const baseNow = input.now ?? testNow;

        return [
          createEvent({
            attemptCount: claimCount,
            claimUntil: new Date(baseNow.getTime() + 60_000),
          }),
        ];
      },

      getActivityConflictAssignmentCandidates: async () =>
        candidates,

      createActivityConflictReplacementProcessOnce: async (input) => {
        if (input.assignmentId === 101) {
          firstAssignmentCalls++;

          return createReplacementResult(
            101,
            firstAssignmentCalls === 1
              ? "CREATED"
              : "ALREADY_EXISTS",
          );
        }

        if (input.assignmentId === 102) {
          secondAssignmentCalls++;

          if (secondAssignmentCalls === 1) {
            throw new Error("Temporary persistence failure");
          }

          return createReplacementResult(102, "CREATED");
        }

        throw new Error("Assignment tidak dikenal");
      },

      failOutboxEvent: async () => {
        retryCalls++;
        return {
          outcome: "RETRY_SCHEDULED",
          nextRetryAt: new Date(testNow.getTime() + 60_000),
        };
      },

      completeOutboxEvent: async () => {
        completeCalls++;
        return { outcome: "COMPLETED" };
      },
    });

    const firstRun = await runScheduleChangeProcessor(
      persistence,
      { now: testNow },
    );

    assert.equal(firstRun.retriedEvents, 1);
    assert.equal(firstRun.completedEvents, 0);
    assert.equal(completeCalls, 0);

    const secondRun = await runScheduleChangeProcessor(
      persistence,
      { now: new Date(testNow.getTime() + 60_000) },
    );

    assert.equal(secondRun.completedEvents, 1);
    assert.equal(secondRun.alreadyExists, 1);
    assert.equal(secondRun.created, 1);

    assert.equal(firstAssignmentCalls, 2);
    assert.equal(secondAssignmentCalls, 2);
    assert.equal(retryCalls, 1);
    assert.equal(completeCalls, 1);
  });
  it("tidak menyelesaikan atau menggagalkan Outbox jika lease claim sudah kedaluwarsa", async () => {
    let completeCalled = false;
    let failCalled = false;
    let candidateQueryCalled = false;

    const persistence = createMockPersistence({
      claimOutboxEvents: async () => [
        createEvent({
          claimUntil: new Date(testNow.getTime() - 1_000),
        }),
      ],
      getActivityConflictAssignmentCandidates: async () => {
        candidateQueryCalled = true;
        return [candidate];
      },
      completeOutboxEvent: async () => {
        completeCalled = true;
        return { outcome: "COMPLETED" };
      },
      failOutboxEvent: async () => {
        failCalled = true;
        return { outcome: "FAILED" };
      },
    });

    const result = await runScheduleChangeProcessor(persistence, {
      now: testNow,
    });

    assert.equal(result.claimLostEvents, 1);
    assert.equal(result.completedEvents, 0);
    assert.equal(result.failedEvents, 0);
    assert.equal(result.retriedEvents, 0);
    assert.equal(candidateQueryCalled, false);
    assert.equal(completeCalled, false);
    assert.equal(failCalled, false);
  });

  it("mengembalikan error jika limit tidak valid", async () => {
    const persistence = createMockPersistence();

    await assert.rejects(
      () =>
        runScheduleChangeProcessor(persistence, {
          limit: 0,
        }),
      /limit harus berupa bilangan bulat positif/,
    );
  });
});


