import { describe, expect, it, vi, beforeEach } from "vitest";
import { saveMentorScheduleChangeWithOutbox } from "../../../src/modules/schedules/schedules.persistence";
import { createScheduleChangePersistenceAdapter } from "../../../src/modules/scheduling/workers/schedule-change.persistence.adapter";
import { runScheduleChangeProcessor } from "../../../src/modules/scheduling/workers/schedule-change.processor";

const { outboxStore, prismaMock } = vi.hoisted(() => {
  const store: Array<{
    id: string;
    eventId: string;
    eventType: string;
    payload: unknown;
    scheduledAt: Date | null;
    status: string;
  }> = [];

  const tx = {
    mentor: {
      findUnique: vi.fn(async () => ({ id: 5 })),
    },
    outboxEvent: {
      findUnique: vi.fn(async ({ where }: { where: { eventId: string } }) => {
        return store.find((item) => item.eventId === where.eventId) ?? null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const record = {
          id: `outbox-${store.length + 1}`,
          eventId: data.eventId as string,
          eventType: data.eventType as string,
          payload: data.payload,
          scheduledAt: (data.scheduledAt as Date | null) ?? null,
          status: "PENDING",
        };
        store.push(record);
        return record;
      }),
    },
    classschedule: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };

  const prisma = {
    mentor: {
      findUnique: vi.fn(async () => ({ userId: 50 })),
    },
    $transaction: vi.fn(async (cb: (txArg: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  };

  return { outboxStore: store, prismaMock: prisma };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

vi.mock("../../../src/modules/notifications/outbox.persistence", () => ({
  createOutboxEventOnce: vi.fn(
    async (
      input: {
        eventId: string;
        eventType: string;
        payload: unknown;
        scheduledAt?: Date | null;
      },
      tx: {
        outboxEvent: {
          findUnique: (args: {
            where: { eventId: string };
          }) => Promise<(typeof outboxStore)[number] | null>;
          create: (args: {
            data: Record<string, unknown>;
          }) => Promise<(typeof outboxStore)[number]>;
        };
      },
    ) => {
      const existing = await tx.outboxEvent.findUnique({
        where: { eventId: input.eventId },
      });
      if (existing) {
        return {
          outcome: "ALREADY_EXISTS",
          id: existing.id,
          eventId: existing.eventId,
          scheduledAt: existing.scheduledAt,
        };
      }
      const created = await tx.outboxEvent.create({
        data: {
          eventId: input.eventId,
          eventType: input.eventType,
          payload: input.payload,
          scheduledAt: input.scheduledAt ?? null,
        },
      });
      return {
        outcome: "CREATED",
        id: created.id,
        eventId: created.eventId,
        scheduledAt: created.scheduledAt,
      };
    },
  ),
  claimOutboxEvents: vi.fn(),
  completeOutboxEvent: vi.fn(),
  failOutboxEvent: vi.fn(),
}));

describe("Schedule Change Producer-to-Processor Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    outboxStore.length = 0;
  });

  it("memproses payload CREATE dari schedules.persistence hingga createActivityConflictReplacementProcessOnce", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    await prismaMock.$transaction(async () => undefined);
    // Setup mock untuk tx.classschedule.findFirst (no conflict) & create
    const txCallback = prismaMock.$transaction.mock.calls[0][0];
    expect(typeof txCallback).toBe("function");

    // Override $transaction agar kita bisa mengontrol tx.classschedule
    const txLocal = {
      mentor: { findUnique: vi.fn(async () => ({ id: 5 })) },
      outboxEvent: {
        findUnique: vi.fn(async ({ where }: { where: { eventId: string } }) => {
          return outboxStore.find((item) => item.eventId === where.eventId) ?? null;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const record = {
            id: `outbox-${outboxStore.length + 1}`,
            eventId: data.eventId as string,
            eventType: data.eventType as string,
            payload: data.payload,
            scheduledAt: (data.scheduledAt as Date | null) ?? null,
            status: "PENDING",
          };
          outboxStore.push(record);
          return record;
        }),
      },
      classschedule: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({
          id: 77,
          userId: 50,
          semesterId: 2,
          courseName: "Basis Data",
          dayOfWeek: 1,
          startTime: "09:00",
          endTime: "11:00",
          location: "R-201",
        })),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };
    prismaMock.$transaction.mockImplementation(
      async (cb: (txArg: typeof txLocal) => Promise<unknown>) => cb(txLocal),
    );

    const produced = await saveMentorScheduleChangeWithOutbox({
      action: "CREATE",
      userId: 50,
      idempotencyKey: "create-sched-1",
      data: {
        courseName: "Basis Data",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "11:00",
        location: "R-201",
      },
      now,
    });

    expect(produced.outcome).toBe("CREATED");
    expect(produced.scheduleChangeEventId.startsWith("SC:")).toBe(true);
    expect(outboxStore).toHaveLength(1);

    // Retry producer dengan idempotencyKey yang sama tidak membuat outbox baru
    const retriedProduce = await saveMentorScheduleChangeWithOutbox({
      action: "CREATE",
      userId: 50,
      idempotencyKey: "create-sched-1",
      data: {
        courseName: "Basis Data",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "11:00",
        location: "R-201",
      },
      now,
    });
    expect(retriedProduce.outcome).toBe("ALREADY_EXISTS");
    expect(outboxStore).toHaveLength(1);

    const outboxRecord = outboxStore[0];

    const claimOutboxEventsMock = vi.fn(async () => [
      {
        id: outboxRecord.id,
        eventId: outboxRecord.eventId,
        eventType: outboxRecord.eventType,
        payload: outboxRecord.payload,
        claimToken: "claim-sc-1",
        attemptCount: 1,
        claimUntil: new Date(now.getTime() + 60_000),
        scheduledAt: outboxRecord.scheduledAt,
      },
    ]);
    const completeOutboxEventMock = vi.fn(async () => ({
      outcome: "COMPLETED" as const,
    }));
    const failOutboxEventMock = vi.fn();
    const getCandidatesMock = vi.fn(async () => [
      {
        assignmentId: 301,
        mentorId: 5,
        startAt: new Date("2026-12-21T02:00:00.000Z"),
        endAt: new Date("2026-12-21T04:00:00.000Z"),
        status: "ACCEPTED" as const,
      },
      {
        assignmentId: 302,
        mentorId: 5,
        startAt: new Date("2026-12-28T02:00:00.000Z"),
        endAt: new Date("2026-12-28T04:00:00.000Z"),
        status: "PENDING" as const,
      },
    ]);
    const createReplacementMock = vi
      .fn()
      .mockResolvedValueOnce({
        outcome: "CREATED" as const,
        replacementProcessId: "rp-301",
        nextRetryAt: null,
      })
      .mockResolvedValueOnce({
        outcome: "SUPERSEDED" as const,
        replacementProcessId: null,
        nextRetryAt: null,
      });

    const adapter = createScheduleChangePersistenceAdapter({
      claimOutboxEvents: claimOutboxEventsMock,
      completeOutboxEvent: completeOutboxEventMock,
      failOutboxEvent: failOutboxEventMock,
      getActivityConflictAssignmentCandidates: getCandidatesMock,
      createActivityConflictReplacementProcessOnce: createReplacementMock,
    });

    const processorResult = await runScheduleChangeProcessor(adapter, { now });

    expect(processorResult).toEqual({
      status: "COMPLETED",
      claimedEvents: 1,
      completedEvents: 1,
      cancelledEvents: 0,
      claimLostEvents: 0,
      retriedEvents: 0,
      failedEvents: 0,
      deletedEvents: 0,
      candidates: 2,
      created: 1,
      alreadyExists: 0,
      deferred: 0,
      superseded: 1,
      errors: [],
    });

    expect(createReplacementMock).toHaveBeenCalledWith(
      expect.objectContaining({
        assignmentId: 301,
        mentorId: 5,
        scheduleChangeEventId: produced.scheduleChangeEventId,
        changedAt: now,
        schedule: expect.objectContaining({
          id: 77,
          userId: 50,
          dayOfWeek: 1,
        }),
      }),
    );
    expect(completeOutboxEventMock).toHaveBeenCalledWith({
      eventId: produced.scheduleChangeEventId,
      claimToken: "claim-sc-1",
      notifications: [],
      now,
    });
  });

  it("menyelesaikan event DELETE tanpa mencari kandidat replacement", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    const txLocal = {
      mentor: { findUnique: vi.fn(async () => ({ id: 5 })) },
      outboxEvent: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const record = {
            id: "outbox-del-1",
            eventId: data.eventId as string,
            eventType: data.eventType as string,
            payload: data.payload,
            scheduledAt: (data.scheduledAt as Date | null) ?? null,
            status: "PENDING",
          };
          outboxStore.push(record);
          return record;
        }),
      },
      classschedule: {
        findFirst: vi.fn(async () => ({
          id: 88,
          userId: 50,
          semesterId: 2,
          courseName: "Algoritma",
          dayOfWeek: 2,
          startTime: "10:00",
          endTime: "12:00",
          location: null,
        })),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(async () => ({ id: 88 })),
      },
    };
    prismaMock.$transaction.mockImplementation(
      async (cb: (txArg: typeof txLocal) => Promise<unknown>) => cb(txLocal),
    );

    const produced = await saveMentorScheduleChangeWithOutbox({
      action: "DELETE",
      userId: 50,
      idempotencyKey: "delete-sched-88",
      scheduleId: 88,
      now,
    });

    expect(produced.outcome).toBe("DELETED");

    const outboxRecord = outboxStore[0];
    const getCandidatesMock = vi.fn();
    const createReplacementMock = vi.fn();
    const completeOutboxEventMock = vi.fn(async () => ({
      outcome: "COMPLETED" as const,
    }));

    const adapter = createScheduleChangePersistenceAdapter({
      claimOutboxEvents: vi.fn(async () => [
        {
          id: outboxRecord.id,
          eventId: outboxRecord.eventId,
          eventType: outboxRecord.eventType,
          payload: outboxRecord.payload,
          claimToken: "claim-del-1",
          attemptCount: 1,
          claimUntil: new Date(now.getTime() + 60_000),
          scheduledAt: outboxRecord.scheduledAt,
        },
      ]),
      completeOutboxEvent: completeOutboxEventMock,
      failOutboxEvent: vi.fn(),
      getActivityConflictAssignmentCandidates: getCandidatesMock,
      createActivityConflictReplacementProcessOnce: createReplacementMock,
    });

    const result = await runScheduleChangeProcessor(adapter, { now });

    expect(result.completedEvents).toBe(1);
    expect(result.deletedEvents).toBe(1);
    expect(result.failedEvents).toBe(0);
    expect(getCandidatesMock).not.toHaveBeenCalled();
    expect(createReplacementMock).not.toHaveBeenCalled();
  });

  it("memproses payload UPDATE (oldSchedule -> before, newSchedule -> after) dengan DEFERRED dan ALREADY_EXISTS secara idempotent", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");

    const txLocal = {
      mentor: { findUnique: vi.fn(async () => ({ id: 5 })) },
      outboxEvent: {
        findUnique: vi.fn(async ({ where }: { where: { eventId: string } }) => {
          return outboxStore.find((item) => item.eventId === where.eventId) ?? null;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          const record = {
            id: `outbox-upd-${outboxStore.length + 1}`,
            eventId: data.eventId as string,
            eventType: data.eventType as string,
            payload: data.payload,
            scheduledAt: (data.scheduledAt as Date | null) ?? null,
            status: "PENDING",
          };
          outboxStore.push(record);
          return record;
        }),
      },
      classschedule: {
        findFirst: vi
          .fn()
          // 1. Cari jadwal lama milik user
          .mockResolvedValueOnce({
            id: 90,
            userId: 50,
            semesterId: 2,
            courseName: "Jaringan Komputer",
            dayOfWeek: 3,
            startTime: "08:00",
            endTime: "10:00",
            location: "R-101",
          })
          // 2. Cek bentrok jadwal lain -> tidak ada
          .mockResolvedValueOnce(null),
        create: vi.fn(),
        update: vi.fn(async () => ({
          id: 90,
          userId: 50,
          semesterId: 2,
          courseName: "Jaringan Komputer",
          dayOfWeek: 3,
          startTime: "10:00",
          endTime: "12:00",
          location: "R-202",
        })),
        delete: vi.fn(),
      },
    };
    prismaMock.$transaction.mockImplementation(
      async (cb: (txArg: typeof txLocal) => Promise<unknown>) => cb(txLocal),
    );

    const produced = await saveMentorScheduleChangeWithOutbox({
      action: "UPDATE",
      userId: 50,
      idempotencyKey: "update-sched-90",
      scheduleId: 90,
      data: {
        courseName: "Jaringan Komputer",
        dayOfWeek: 3,
        startTime: "10:00",
        endTime: "12:00",
        location: "R-202",
      },
      now,
    });

    expect(produced.outcome).toBe("UPDATED");
    expect(outboxStore).toHaveLength(1);

    const outboxRecord = outboxStore[0];
    const deferredRetryAt = new Date(now.getTime() + 5 * 60_000);

    const createReplacementMock = vi
      .fn()
      .mockResolvedValueOnce({
        outcome: "DEFERRED" as const,
        replacementProcessId: "rp-401",
        nextRetryAt: deferredRetryAt,
      })
      .mockResolvedValueOnce({
        outcome: "ALREADY_EXISTS" as const,
        replacementProcessId: "rp-402",
        nextRetryAt: null,
      });

    const completeOutboxEventMock = vi.fn(async () => ({
      outcome: "COMPLETED" as const,
    }));

    const adapter = createScheduleChangePersistenceAdapter({
      claimOutboxEvents: vi.fn(async () => [
        {
          id: outboxRecord.id,
          eventId: outboxRecord.eventId,
          eventType: outboxRecord.eventType,
          payload: outboxRecord.payload,
          claimToken: "claim-upd-1",
          attemptCount: 1,
          claimUntil: new Date(now.getTime() + 60_000),
          scheduledAt: outboxRecord.scheduledAt,
        },
      ]),
      completeOutboxEvent: completeOutboxEventMock,
      failOutboxEvent: vi.fn(),
      getActivityConflictAssignmentCandidates: vi.fn(async () => [
        {
          assignmentId: 401,
          mentorId: 5,
          startAt: new Date("2026-12-23T03:00:00.000Z"),
          endAt: new Date("2026-12-23T05:00:00.000Z"),
          status: "ACCEPTED" as const,
        },
        {
          assignmentId: 402,
          mentorId: 5,
          startAt: new Date("2026-12-30T03:00:00.000Z"),
          endAt: new Date("2026-12-30T05:00:00.000Z"),
          status: "PENDING" as const,
        },
      ]),
      createActivityConflictReplacementProcessOnce: createReplacementMock,
    });

    const result = await runScheduleChangeProcessor(adapter, { now });

    expect(result).toEqual({
      status: "COMPLETED",
      claimedEvents: 1,
      completedEvents: 1,
      cancelledEvents: 0,
      claimLostEvents: 0,
      retriedEvents: 0,
      failedEvents: 0,
      deletedEvents: 0,
      candidates: 2,
      created: 0,
      alreadyExists: 1,
      deferred: 1,
      superseded: 0,
      errors: [],
    });

    expect(completeOutboxEventMock).toHaveBeenCalledWith({
      eventId: produced.scheduleChangeEventId,
      claimToken: "claim-upd-1",
      notifications: [],
      now,
    });
  });

  it("menangani CLAIM_LOST saat completeOutboxEvent dan failOutboxEvent serta saat lease kedaluwarsa", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");
    const eventId = "SC:claimlosttest000000000000000001";
    const payload = {
      scheduleChangeEventId: eventId,
      action: "CREATE",
      mentorId: 5,
      userId: 50,
      classScheduleId: 91,
      oldSchedule: null,
      newSchedule: {
        id: 91,
        userId: 50,
        semesterId: 2,
        courseName: "Sistem Operasi",
        dayOfWeek: 4,
        startTime: "13:00",
        endTime: "15:00",
        location: "R-301",
      },
      changedAt: now.toISOString(),
    };

    // Kasus 1: completeOutboxEvent mengembalikan CLAIM_LOST
    const adapterCompleteLost = createScheduleChangePersistenceAdapter({
      claimOutboxEvents: vi.fn(async () => [
        {
          id: "outbox-cl-1",
          eventId,
          eventType: "SCHEDULE_CHANGE_REQUESTED",
          payload,
          claimToken: "claim-cl-1",
          attemptCount: 1,
          claimUntil: new Date(now.getTime() + 60_000),
          scheduledAt: null,
        },
      ]),
      completeOutboxEvent: vi.fn(async () => ({ outcome: "CLAIM_LOST" as const })),
      failOutboxEvent: vi.fn(),
      getActivityConflictAssignmentCandidates: vi.fn(async () => []),
      createActivityConflictReplacementProcessOnce: vi.fn(),
    });

    const resCompleteLost = await runScheduleChangeProcessor(adapterCompleteLost, {
      now,
    });
    expect(resCompleteLost.claimLostEvents).toBe(1);
    expect(resCompleteLost.completedEvents).toBe(0);

    // Kasus 2: failOutboxEvent mengembalikan CLAIM_LOST saat error proses
    const failMock = vi.fn(async () => ({ outcome: "CLAIM_LOST" as const }));
    const adapterFailLost = createScheduleChangePersistenceAdapter({
      claimOutboxEvents: vi.fn(async () => [
        {
          id: "outbox-cl-2",
          eventId,
          eventType: "SCHEDULE_CHANGE_REQUESTED",
          payload,
          claimToken: "claim-cl-2",
          attemptCount: 1,
          claimUntil: new Date(now.getTime() + 60_000),
          scheduledAt: null,
        },
      ]),
      completeOutboxEvent: vi.fn(),
      failOutboxEvent: failMock,
      getActivityConflictAssignmentCandidates: vi.fn(async () => {
        throw new Error("DB transient error");
      }),
      createActivityConflictReplacementProcessOnce: vi.fn(),
    });

    const resFailLost = await runScheduleChangeProcessor(adapterFailLost, {
      now,
    });
    expect(resFailLost.claimLostEvents).toBe(1);
    expect(resFailLost.retriedEvents).toBe(0);
    expect(resFailLost.failedEvents).toBe(0);
    expect(failMock).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId,
        claimToken: "claim-cl-2",
        now,
      }),
    );
  });
});
