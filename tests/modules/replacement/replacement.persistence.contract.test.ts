import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, txMock, createOutboxEventOnceMock } = vi.hoisted(() => {
  const txMock = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    replacementProcess: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    assignment: {
      update: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
    mentor: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    permission: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    replacementattempt: {
      findFirst: vi.fn(),
      create: vi.fn(),
      upsert: vi.fn(),
    },
    assignmentMentorHistory: {
      create: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
  };

  return {
    txMock,
    prismaMock: {
      $transaction: vi.fn(),
      $queryRaw: vi.fn(),
    },
    createOutboxEventOnceMock: vi.fn(),
  };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
}));

vi.mock("../../../src/modules/notifications/outbox.persistence", () => ({
  createOutboxEventOnce: createOutboxEventOnceMock,
}));

import {
  claimReplacementProcess,
  getEligibleMentorCandidates,
  recordReplacementAttempt,
  recordTechnicalRetry,
  releaseAssignmentMentorWithoutReplacement,
  releaseReplacementProcessClaim,
  ReplacementPersistenceError,
  revalidateReplacementContext,
  revalidateTechnicalRecoveryCandidate,
  scheduleReplacementRetry,
  transferAssignmentMentor,
} from "../../../src/modules/replacements/replacement.persistence";
import { validateNotificationWorkerEvent } from "../../../src/modules/notifications/notification.validator";

const now = new Date("2026-12-16T02:00:00.000Z");
const futureLockUntil = new Date("2030-01-01T00:00:00.000Z");
const assignmentStartAt = new Date("2026-12-16T05:00:00.000Z");
const assignmentEndAt = new Date("2026-12-16T06:00:00.000Z");

function makeLockedProcess(overrides: Record<string, unknown> = {}) {
  return {
    id: "proc-1",
    assignmentId: 101,
    permissionId: 5,
    triggerType: "PERMISSION",
    status: "PROCESSING",
    processLockToken: "proc-lock-1",
    processLockUntil: futureLockUntil,
    technicalRetryMentorId: null,
    technicalRetryCount: 0,
    technicalRecoveryPending: false,
    permission: {
      id: 5,
      status: "REPLACEMENT_PENDING",
    },
    assignment: {
      id: 101,
      mentorId: 10,
      startAt: assignmentStartAt,
      endAt: assignmentEndAt,
      status: "ACCEPTED",
      replacementOwnerProcessId: "proc-1",
      replacementLockToken: "assign-lock-1",
      replacementLockUntil: futureLockUntil,
      student: {
        id: 1,
        userId: 1001,
        user: {
          fullName: "Mahasiswa A",
        },
      },
      mentor: {
        id: 10,
        userId: 2010,
        user: {
          fullName: "Mentor Lama",
        },
      },
    },
    candidateSnapshot: {
      createdAt: now,
      candidates: [{ mentorId: 20, position: 0 }],
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();

  prismaMock.$transaction.mockImplementation(async (callback: any) =>
    callback(txMock),
  );
  txMock.$queryRaw.mockResolvedValue([{ id: 101 }]);
  txMock.$executeRaw.mockResolvedValue(0);
  txMock.replacementProcess.findUnique.mockResolvedValue(makeLockedProcess());
  txMock.replacementProcess.update.mockResolvedValue({});
  txMock.assignment.update.mockResolvedValue({});
  txMock.assignment.updateMany.mockResolvedValue({ count: 1 });
  txMock.assignment.findFirst.mockResolvedValue(null);
  txMock.permission.findFirst.mockResolvedValue(null);
  txMock.permission.updateMany.mockResolvedValue({ count: 1 });
  txMock.replacementattempt.findFirst.mockResolvedValue(null);
  txMock.replacementattempt.create.mockResolvedValue({});
  txMock.replacementattempt.upsert.mockResolvedValue({});
  txMock.assignmentMentorHistory.create.mockResolvedValue({});
  txMock.user.findFirst.mockResolvedValue({ id: 9001 });
  createOutboxEventOnceMock.mockResolvedValue({
    outcome: "CREATED",
    id: "outbox-1",
    eventId: "event-1",
    scheduledAt: null,
  });
});

describe("Replacement Persistence Error Contract & Port Operations (Unit/Mock)", () => {
  it("melempar ReplacementPersistenceError dengan .code untuk input invalid", async () => {
    await expect(
      getEligibleMentorCandidates({
        replacementProcessId: "",
        processLockToken: "tok",
        replacementLockToken: "atok",
        assignmentId: 101,
        candidateMentorIds: [],
        excludedMentorIds: [],
      }),
    ).rejects.toMatchObject({
      name: "ReplacementPersistenceError",
      code: "INVALID_REPLACEMENT_CANDIDATE_INPUT",
    });

    await expect(
      recordReplacementAttempt({
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        mentorId: 0,
        status: "REJECTED",
        failureReason: "CANDIDATE_INVALID",
      }),
    ).rejects.toMatchObject({
      name: "ReplacementPersistenceError",
      code: "INVALID_REPLACEMENT_ATTEMPT_INPUT",
    });

    await expect(
      recordTechnicalRetry({
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        mentorId: -1,
      }),
    ).rejects.toMatchObject({
      name: "ReplacementPersistenceError",
      code: "INVALID_TECHNICAL_RETRY_INPUT",
    });

    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(makeLockedProcess({ technicalRetryCount: 99 }));

    await expect(
      recordTechnicalRetry({
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        mentorId: 20,
      }),
    ).rejects.toMatchObject({
      name: "ReplacementPersistenceError",
      code: "TECHNICAL_RETRY_STATE_INVALID",
    });
  });

  it("revalidateReplacementContext mengembalikan READY ketika lock dan assignment valid", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(makeLockedProcess());

    const result = await revalidateReplacementContext(
      {
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
      },
      now,
    );

    expect(result).toEqual({
      status: "READY",
      context: {
        assignmentId: 101,
        status: "ACCEPTED",
        startAt: assignmentStartAt,
        endAt: assignmentEndAt,
        student: {
          studentId: 1,
          userId: 1001,
          fullName: "Mahasiswa A",
        },
        currentMentor: {
          mentorId: 10,
          userId: 2010,
          fullName: "Mentor Lama",
        },
        triggerType: "PERMISSION",
        permissionId: 5,
        replacementLockToken: "assign-lock-1",
        technicalRetryMentorId: null,
      },
    });
  });

  it("revalidateReplacementContext menandai SUPERSEDED jika Assignment sudah COMPLETED", async () => {
    const completedProcess = makeLockedProcess({
      assignment: {
        ...makeLockedProcess().assignment,
        status: "COMPLETED",
      },
    });

    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(completedProcess);

    const result = await revalidateReplacementContext(
      {
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
      },
      now,
    );

    expect(result).toEqual({
      status: "SUPERSEDED",
      assignmentId: 101,
    });
    expect(txMock.replacementProcess.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SUPERSEDED" }),
      }),
    );
  });

  it("revalidateTechnicalRecoveryCandidate mencatat REJECTED dan mereset technical retry jika mentor konflik", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(
        makeLockedProcess({
          technicalRetryMentorId: 20,
          technicalRetryCount: 2,
          technicalRecoveryPending: true,
        }),
      );

    txMock.mentor.findUnique.mockResolvedValue({
      id: 20,
      user: {
        classschedule: [
          {
            dayOfWeek: 3, // Rabu 2026-12-16 WIB
            startTime: "11:30",
            endTime: "13:30",
          },
        ],
      },
    });

    const result = await revalidateTechnicalRecoveryCandidate(
      {
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        replacementLockToken: "assign-lock-1",
        assignmentId: 101,
        mentorId: 20,
      },
      now,
    );

    expect(result).toEqual({
      status: "REJECTED",
      mentorId: 20,
      reason: "SCHEDULE_CONFLICT",
    });
    expect(txMock.replacementattempt.create).toHaveBeenCalledOnce();
    expect(txMock.replacementProcess.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          technicalRetryMentorId: null,
          technicalRetryCount: 0,
          technicalRecoveryPending: false,
        },
      }),
    );
  });

  it("scheduleReplacementRetry melempar CUTOFF_REACHED tanpa mutasi saat melewati H-15", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(makeLockedProcess());

    const atCutoff = new Date(assignmentStartAt.getTime() - 15 * 60 * 1000);

    await expect(
      scheduleReplacementRetry(
        {
          replacementProcessId: "proc-1",
          processLockToken: "proc-lock-1",
          reason: "NO_ELIGIBLE_MENTOR",
        },
        atCutoff,
      ),
    ).rejects.toBeInstanceOf(ReplacementPersistenceError);

    expect(txMock.replacementProcess.update).not.toHaveBeenCalled();
  });

  it("transferAssignmentMentor memindahkan mentor dan menghasilkan Outbox REPLACEMENT_COMPLETED & ASSIGNMENT_UPCOMING yang valid", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(makeLockedProcess());

    txMock.mentor.findUnique
      .mockResolvedValueOnce({
        id: 20,
        userId: 2020,
        user: { fullName: "Mentor Pengganti" },
      })
      .mockResolvedValueOnce({
        id: 20,
        user: { classschedule: [] },
      });

    const result = await transferAssignmentMentor(
      {
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        replacementLockToken: "assign-lock-1",
        assignmentId: 101,
        currentMentorId: 10,
        replacementMentorId: 20,
        triggerType: "PERMISSION",
        permissionId: 5,
      },
      now,
    );

    expect(result).toEqual({
      assignmentId: 101,
      previousMentorId: 10,
      replacementMentorId: 20,
    });

    expect(createOutboxEventOnceMock).toHaveBeenCalledTimes(2);

    const completedEvent = createOutboxEventOnceMock.mock.calls[0][0];
    expect(completedEvent.eventId).toBe("REPLACEMENT_COMPLETED:proc-1");
    expect(() =>
      validateNotificationWorkerEvent({
        eventType: completedEvent.eventType,
        payload: completedEvent.payload,
      }),
    ).not.toThrow();

    const upcomingEvent = createOutboxEventOnceMock.mock.calls[1][0];
    expect(upcomingEvent.eventId).toBe("ASSIGNMENT_UPCOMING:REPLACEMENT:proc-1");
    expect(() =>
      validateNotificationWorkerEvent({
        eventType: upcomingEvent.eventType,
        payload: upcomingEvent.payload,
      }),
    ).not.toThrow();
  });

  it("releaseAssignmentMentorWithoutReplacement merilis assignment dan menghasilkan Outbox REPLACEMENT_UNFULFILLED yang valid", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(makeLockedProcess());

    const atCutoff = new Date(assignmentStartAt.getTime() - 15 * 60 * 1000);

    await releaseAssignmentMentorWithoutReplacement(
      {
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        replacementLockToken: "assign-lock-1",
        assignmentId: 101,
        currentMentorId: 10,
        triggerType: "PERMISSION",
        permissionId: 5,
        reason: "NO_REPLACEMENT_FOUND",
      },
      atCutoff,
    );

    expect(txMock.assignment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "UNFULFILLED",
          mentorId: null,
          unfulfilledReason: "NO_REPLACEMENT_FOUND",
        }),
      }),
    );

    expect(createOutboxEventOnceMock).toHaveBeenCalledOnce();
    const unfulfilledEvent = createOutboxEventOnceMock.mock.calls[0][0];
    expect(unfulfilledEvent.eventId).toBe("REPLACEMENT_UNFULFILLED:proc-1");
    expect(() =>
      validateNotificationWorkerEvent({
        eventType: unfulfilledEvent.eventType,
        payload: unfulfilledEvent.payload,
      }),
    ).not.toThrow();
  });

  it("claimReplacementProcess mengklaim task RETRY dan mengunci Assignment + ReplacementProcess secara atomik", async () => {
    txMock.replacementProcess.findUnique.mockResolvedValue({ assignmentId: 101 });
    txMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 101,
          startAt: assignmentStartAt,
          replacementOwnerProcessId: null,
          replacementLockUntil: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "proc-1",
          assignmentId: 101,
          status: "PENDING",
          nextRetryAt: null,
          processLockUntil: null,
        },
      ]);

    const result = await claimReplacementProcess({
      replacementProcessId: "proc-1",
      lockDurationMs: 60_000,
      now,
    });

    expect(result.claimed).toBe(true);
    if (result.claimed) {
      expect(result.task.kind).toBe("RETRY");
      expect(result.assignmentId).toBe(101);
    }
    expect(txMock.replacementProcess.update).toHaveBeenCalledOnce();
    expect(txMock.assignment.update).toHaveBeenCalledOnce();
  });

  it("claimReplacementProcess mengembalikan ALREADY_CLAIMED jika lock masih aktif", async () => {
    txMock.replacementProcess.findUnique.mockResolvedValue({ assignmentId: 101 });
    txMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 101,
          startAt: assignmentStartAt,
          replacementOwnerProcessId: "proc-1",
          replacementLockUntil: futureLockUntil,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "proc-1",
          assignmentId: 101,
          status: "PROCESSING",
          nextRetryAt: null,
          processLockUntil: futureLockUntil,
        },
      ]);

    const result = await claimReplacementProcess({
      replacementProcessId: "proc-1",
      lockDurationMs: 60_000,
      now,
    });

    expect(result).toEqual({
      claimed: false,
      reason: "ALREADY_CLAIMED",
    });
  });

  it("releaseReplacementProcessClaim mengembalikan proses ke RETRY_WAIT dan melepaskan lock", async () => {
    txMock.replacementProcess.findUnique.mockResolvedValue({ assignmentId: 101 });
    txMock.$queryRaw
      .mockResolvedValueOnce([{ id: 101 }])
      .mockResolvedValueOnce([
        {
          id: "proc-1",
          status: "PROCESSING",
          processLockToken: "proc-lock-1",
        },
      ]);

    const result = await releaseReplacementProcessClaim({
      replacementProcessId: "proc-1",
      processLockToken: "proc-lock-1",
      retryDelayMs: 30_000,
      now,
    });

    expect(result).toBe("RELEASED");
    expect(txMock.replacementProcess.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "RETRY_WAIT",
          processLockToken: null,
          processLockUntil: null,
        }),
      }),
    );
  });

  it("revalidateTechnicalRecoveryCandidate menolak mentor yang memiliki permissionConflict dan membersihkan technicalRetryMentorId", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(
        makeLockedProcess({
          technicalRetryMentorId: 20,
          technicalRetryCount: 1,
          technicalRecoveryPending: true,
        }),
      );

    txMock.mentor.findUnique.mockResolvedValueOnce({
      id: 20,
      user: { classschedule: [] },
    });
    txMock.assignment.findFirst.mockResolvedValueOnce(null);
    txMock.permission.findFirst.mockResolvedValueOnce({ id: 777 });

    const result = await revalidateTechnicalRecoveryCandidate(
      {
        replacementProcessId: "proc-1",
        processLockToken: "proc-lock-1",
        replacementLockToken: "assign-lock-1",
        assignmentId: 101,
        mentorId: 20,
      },
      now,
    );

    expect(result).toEqual({
      status: "REJECTED",
      mentorId: 20,
      reason: "ASSIGNMENT_CONFLICT",
    });

    expect(txMock.replacementattempt.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          replacementProcessId: "proc-1",
          mentorId: 20,
          status: "REJECTED",
        }),
      }),
    );

    expect(txMock.replacementProcess.update).toHaveBeenCalledWith({
      where: { id: "proc-1" },
      data: {
        technicalRetryMentorId: null,
        technicalRetryCount: 0,
        technicalRecoveryPending: false,
      },
    });
  });

  it("getEligibleMentorCandidates menyaring mentor yang memiliki permissionConflict aktif", async () => {
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 101 })
      .mockResolvedValueOnce(makeLockedProcess());

    txMock.mentor.findMany.mockResolvedValueOnce([
      { id: 20, user: { id: 2020, fullName: "Mentor Izin" } },
      { id: 21, user: { id: 2021, fullName: "Mentor Aman" } },
    ]);

    txMock.mentor.findUnique
      .mockResolvedValueOnce({
        id: 20,
        user: { classschedule: [] },
      })
      .mockResolvedValueOnce({
        id: 21,
        user: { classschedule: [] },
      });

    txMock.assignment.findFirst.mockResolvedValue(null);
    txMock.permission.findFirst
      .mockResolvedValueOnce({ id: 888 }) // Mentor 20 sedang izin aktif
      .mockResolvedValueOnce(null); // Mentor 21 aman

    const candidates = await getEligibleMentorCandidates({
      replacementProcessId: "proc-1",
      processLockToken: "proc-lock-1",
      replacementLockToken: "assign-lock-1",
      assignmentId: 101,
      candidateMentorIds: [20, 21],
      excludedMentorIds: [10],
    });

    expect(candidates).toEqual([
      { mentorId: 21, userId: 2021, fullName: "Mentor Aman" },
    ]);
  });
});
