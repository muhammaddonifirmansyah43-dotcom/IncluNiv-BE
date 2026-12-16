import { beforeEach, describe, expect, it, vi } from "vitest";

const { outboxStore, prismaMock, txMock } = vi.hoisted(() => {
  const store: Array<{
    id: string;
    eventId: string;
    eventType: string;
    payload: unknown;
    scheduledAt: Date | null;
  }> = [];

  const tx = {
    $queryRaw: vi.fn(),
    student: {
      findUnique: vi.fn(),
    },
    classschedule: {
      findUnique: vi.fn(),
    },
    mentor: {
      findUnique: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
    assignment: {
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    initialMatchingProcess: {
      create: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    outboxEvent: {
      findUnique: vi.fn(
        async ({ where }: { where: { eventId: string } }) =>
          store.find((item) => item.eventId === where.eventId) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const record = {
          id: `outbox-${store.length + 1}`,
          eventId: data.eventId as string,
          eventType: data.eventType as string,
          payload: data.payload,
          scheduledAt: (data.scheduledAt as Date | null) ?? null,
        };
        store.push(record);
        return record;
      }),
    },
  };

  const prisma = {
    $transaction: vi.fn(async (cb: (txArg: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  };

  return { outboxStore: store, prismaMock: prisma, txMock: tx };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

import {
  assignMentorToAssignment,
  createAssignmentWithoutMentor,
  finalizeInitialMatchingWithoutMentor,
} from "../../../src/modules/assignments/initial-matching.persistence";
import { createOutboxEventOnce } from "../../../src/modules/notifications/outbox.persistence";
import {
  NotificationPayloadValidationError,
  validateNotificationWorkerEvent,
} from "../../../src/modules/notifications/notification.validator";
import { dispatchNotificationEvent } from "../../../src/modules/notifications/notification.dispatcher";

describe("Initial Matching Producer -> Notification Validator Contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    outboxStore.length = 0;
  });

  it("createAssignmentWithoutMentor tidak membuat ASSIGNMENT_UPCOMING sebelum mentor ditetapkan (mencegah mentorName kosong/duplikat)", async () => {
    const occurrenceDate = new Date("2026-12-21T00:00:00.000Z"); // Senin
    const startAt = new Date("2026-12-21T02:00:00.000Z"); // 09:00 WIB
    const endAt = new Date("2026-12-21T04:00:00.000Z");

    txMock.student.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 110,
    });
    txMock.classschedule.findUnique.mockResolvedValueOnce({
      id: 20,
      userId: 110,
      dayOfWeek: 1,
      location: "Ruang A",
    });
    txMock.assignment.findFirst.mockResolvedValueOnce(null);
    txMock.assignment.create.mockResolvedValueOnce({ id: 101 });
    txMock.initialMatchingProcess.create.mockResolvedValueOnce({
      id: "imp-101",
    });

    const result = await createAssignmentWithoutMentor({
      studentId: 10,
      classScheduleId: 20,
      occurrenceDate,
      startAt,
      endAt,
      location: "Ruang A",
    });

    expect(result.outcome).toBe("CREATED");
    expect(result.assignmentId).toBe(101);
    expect(outboxStore).toHaveLength(0);
  });

  it("assignMentorToAssignment menghasilkan ASSIGNMENT_ASSIGNED (2 recipient) dan ASSIGNMENT_UPCOMING (1 recipient) yang lolos validateNotificationWorkerEvent & dispatcher asli", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");
    const startAt = new Date("2026-12-21T02:00:00.000Z");
    const endAt = new Date("2026-12-21T04:00:00.000Z");

    txMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: "imp-101",
          assignmentId: 101,
          status: "PROCESSING",
          processLockToken: "lock-101",
          processLockUntil: new Date(now.getTime() + 60_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 101,
          studentId: 10,
          mentorId: null,
          startAt,
          endAt,
          status: "PENDING",
        },
      ]);

    txMock.mentor.findUnique
      .mockResolvedValueOnce({
        id: 5,
        userId: 205,
        user: { fullName: "Budi Pendamping" },
      })
      .mockResolvedValueOnce({
        id: 5,
        user: { classschedule: [] },
      });
    txMock.student.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 110,
      user: { fullName: "Ani Mahasiswa" },
    });
    txMock.assignment.findFirst.mockResolvedValueOnce(null);
    txMock.assignment.updateMany.mockResolvedValueOnce({ count: 1 });
    txMock.initialMatchingProcess.updateMany.mockResolvedValueOnce({
      count: 1,
    });

    const res = await assignMentorToAssignment({
      assignmentId: 101,
      mentorId: 5,
      processLockToken: "lock-101",
      now,
    });

    expect(res.outcome).toBe("ASSIGNED");
    expect(outboxStore).toHaveLength(2);

    const assignedEvent = outboxStore.find(
      (e) => e.eventType === "ASSIGNMENT_ASSIGNED",
    );
    const upcomingEvent = outboxStore.find(
      (e) => e.eventType === "ASSIGNMENT_UPCOMING",
    );

    expect(assignedEvent).toBeDefined();
    expect(upcomingEvent).toBeDefined();
    expect(upcomingEvent?.scheduledAt).toEqual(
      new Date(startAt.getTime() - 60 * 60 * 1000),
    );

    // Validasi NYATA terhadap Notification Validator & Dispatcher (tanpa mock)
    const validatedAssigned = validateNotificationWorkerEvent({
      eventType: assignedEvent!.eventType,
      payload: assignedEvent!.payload,
    });
    const assignedDrafts = dispatchNotificationEvent(validatedAssigned);
    expect(assignedDrafts).toHaveLength(2);
    expect(assignedDrafts.map((d) => d.userId).sort()).toEqual([110, 205]);

    const validatedUpcoming = validateNotificationWorkerEvent({
      eventType: upcomingEvent!.eventType,
      payload: upcomingEvent!.payload,
    });
    const upcomingDrafts = dispatchNotificationEvent(validatedUpcoming);
    expect(upcomingDrafts).toHaveLength(1);
    expect(upcomingDrafts[0].userId).toBe(110);
    expect(upcomingDrafts[0].body).toContain("Budi Pendamping");

    // Verifikasi idempotensi: panggilan ulang createOutboxEventOnce tidak membuat duplikat
    const retryUpcoming = await createOutboxEventOnce(
      {
        eventId: upcomingEvent!.eventId,
        eventType: "ASSIGNMENT_UPCOMING",
        scheduledAt: upcomingEvent!.scheduledAt,
        payload: upcomingEvent!.payload,
      },
      txMock as never,
    );
    expect(retryUpcoming.outcome).toBe("ALREADY_EXISTS");
    expect(outboxStore).toHaveLength(2);
  });

  it("finalizeInitialMatchingWithoutMentor menghasilkan ASSIGNMENT_UNFULFILLED (2 recipient, tanpa properti reason ekstra) yang lolos validateNotificationWorkerEvent & dispatcher asli", async () => {
    const now = new Date("2026-12-21T01:45:00.000Z"); // Tepat H-15
    const startAt = new Date("2026-12-21T02:00:00.000Z");

    txMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: "imp-102",
          assignmentId: 102,
          status: "PROCESSING",
          processLockToken: "lock-102",
          processLockUntil: new Date(now.getTime() + 60_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 102,
          studentId: 10,
          mentorId: null,
          startAt,
          status: "PENDING",
        },
      ]);

    txMock.assignment.updateMany.mockResolvedValueOnce({ count: 1 });
    txMock.initialMatchingProcess.updateMany.mockResolvedValueOnce({
      count: 1,
    });
    txMock.student.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 110,
      user: { fullName: "Ani Mahasiswa" },
    });
    txMock.user.findFirst.mockResolvedValueOnce({ id: 9001 });

    const res = await finalizeInitialMatchingWithoutMentor({
      assignmentId: 102,
      processLockToken: "lock-102",
      now,
    });

    expect(res.outcome).toBe("UNFULFILLED");
    expect(res.reason).toBe("NO_MENTOR_AVAILABLE");
    expect(outboxStore).toHaveLength(1);

    // Pastikan alasan tetap disimpan di model Assignment
    expect(txMock.assignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: "UNFULFILLED",
          unfulfilledReason: "NO_MENTOR_AVAILABLE",
        },
      }),
    );

    const unfulfilledEvent = outboxStore[0];
    expect(unfulfilledEvent.eventType).toBe("ASSIGNMENT_UNFULFILLED");
    expect(
      Object.prototype.hasOwnProperty.call(
        unfulfilledEvent.payload as object,
        "reason",
      ),
    ).toBe(false);

    // Validasi NYATA terhadap Notification Validator & Dispatcher (tanpa mock)
    const validated = validateNotificationWorkerEvent({
      eventType: unfulfilledEvent.eventType,
      payload: unfulfilledEvent.payload,
    });
    const drafts = dispatchNotificationEvent(validated);
    expect(drafts).toHaveLength(2);
    expect(drafts.map((d) => d.userId).sort((a, b) => a - b)).toEqual([
      110, 9001,
    ]);
  });

  it("validator menolak payload lama yang invalid (tanpa recipients, mentorName kosong, atau membawa properti ekstra reason)", () => {
    expect(() =>
      validateNotificationWorkerEvent({
        eventType: "ASSIGNMENT_ASSIGNED",
        payload: { assignmentId: 101 },
      }),
    ).toThrow(NotificationPayloadValidationError);

    expect(() =>
      validateNotificationWorkerEvent({
        eventType: "ASSIGNMENT_UNFULFILLED",
        payload: {
          assignmentId: 102,
          reason: "NO_MENTOR_AVAILABLE",
          recipients: [
            { userId: 110, templateKey: "ASSIGNMENT_UNFULFILLED_STUDENT", data: {} },
            {
              userId: 9001,
              templateKey: "ASSIGNMENT_UNFULFILLED_ADMIN",
              data: { assignmentId: 102, studentName: "Ani" },
            },
          ],
        },
      }),
    ).toThrow(NotificationPayloadValidationError);

    expect(() =>
      validateNotificationWorkerEvent({
        eventType: "ASSIGNMENT_UPCOMING",
        payload: {
          assignmentId: 101,
          recipients: [
            {
              userId: 110,
              templateKey: "ASSIGNMENT_UPCOMING_STUDENT",
              data: {
                startAt: "2026-12-21T02:00:00.000Z",
                mentorName: "",
              },
            },
          ],
        },
      }),
    ).toThrow(NotificationPayloadValidationError);
  });

  it("kegagalan pembuatan Outbox membatalkan transaksi sehingga Assignment dan Outbox tetap konsisten", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");
    const startAt = new Date("2026-12-21T02:00:00.000Z");
    const endAt = new Date("2026-12-21T04:00:00.000Z");

    txMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: "imp-103",
          assignmentId: 103,
          status: "PROCESSING",
          processLockToken: "lock-103",
          processLockUntil: new Date(now.getTime() + 60_000),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 103,
          studentId: 10,
          mentorId: null,
          startAt,
          endAt,
          status: "PENDING",
        },
      ]);

    txMock.mentor.findUnique
      .mockResolvedValueOnce({
        id: 5,
        userId: 205,
        user: { fullName: "Budi Pendamping" },
      })
      .mockResolvedValueOnce({
        id: 5,
        user: { classschedule: [] },
      });
    txMock.student.findUnique.mockResolvedValueOnce({
      id: 10,
      userId: 110,
      user: { fullName: "Ani Mahasiswa" },
    });
    txMock.assignment.findFirst.mockResolvedValueOnce(null);
    txMock.assignment.updateMany.mockResolvedValueOnce({ count: 1 });
    txMock.initialMatchingProcess.updateMany.mockResolvedValueOnce({
      count: 1,
    });
    txMock.outboxEvent.create.mockRejectedValueOnce(
      new Error("Outbox write failed"),
    );

    await expect(
      assignMentorToAssignment({
        assignmentId: 103,
        mentorId: 5,
        processLockToken: "lock-103",
        now,
      }),
    ).rejects.toThrow("Outbox write failed");

    // Transaksi tunggal prisma.$transaction melempar error -> MySQL me-rollback seluruh perubahan
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(outboxStore).toHaveLength(0);
  });
});
