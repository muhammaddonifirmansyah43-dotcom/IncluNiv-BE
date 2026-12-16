import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  createReplacementOrchestratorDependencies,
  createReplacementWorkerPersistence,
  createReplacementWorkerRunner,
  startReplacementWorkerRuntime,
} from "../../../src/modules/replacement/replacement.runtime";
import { runReplacementWorker } from "../../../src/modules/replacement/replacement.worker";

const { prismaMock, txMock } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(async () => 0),
    replacementProcess: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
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
    replacementProcessCandidateSnapshot: {
      create: vi.fn(),
    },
    replacementProcessCandidate: {
      createMany: vi.fn(),
    },
    replacementattempt: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    assignmentMentorHistory: {
      create: vi.fn(),
    },
    permission: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
    outboxEvent: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  };

  const prisma = {
    $queryRaw: vi.fn(),
    $transaction: vi.fn(async (cb: (txArg: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  };

  return { prismaMock: prisma, txMock: tx };
});

vi.mock("../../../src/config/prisma", () => ({
  prisma: prismaMock,
  default: prismaMock,
}));

vi.mock("../../../src/modules/notifications/outbox.persistence", () => ({
  createOutboxEventOnce: vi.fn(async () => ({
    outcome: "CREATED",
    id: "outbox-1",
    eventId: "REPLACEMENT_COMPLETED:rp-1",
    scheduledAt: null,
  })),
}));

describe("Replacement Runtime Wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("menghubungkan worker persistence dan orchestrator dependencies dengan implementasi konkret", () => {
    const workerPersistence = createReplacementWorkerPersistence();
    const deps = createReplacementOrchestratorDependencies();

    expect(typeof workerPersistence.getDueReplacementProcesses).toBe("function");
    expect(typeof workerPersistence.claimReplacementProcess).toBe("function");
    expect(typeof workerPersistence.releaseReplacementProcessClaim).toBe(
      "function",
    );

    expect(typeof deps.persistence.revalidateReplacementContext).toBe(
      "function",
    );
    expect(typeof deps.persistence.saveInitialCandidateSnapshot).toBe(
      "function",
    );
    expect(typeof deps.persistence.getAttemptedMentorIds).toBe("function");
    expect(typeof deps.persistence.getEligibleMentorCandidates).toBe(
      "function",
    );
    expect(typeof deps.persistence.recordReplacementAttempt).toBe("function");
    expect(typeof deps.persistence.revalidateTechnicalRecoveryCandidate).toBe(
      "function",
    );
    expect(typeof deps.persistence.recordTechnicalRetry).toBe("function");
    expect(typeof deps.persistence.scheduleReplacementRetry).toBe("function");
    expect(typeof deps.persistence.transferAssignmentMentor).toBe("function");
    expect(
      typeof deps.persistence.releaseAssignmentMentorWithoutReplacement,
    ).toBe("function");
    expect(typeof deps.matcher.matchMentor).toBe("function");
  });

  it("memulihkan proses PROCESSING dengan lock kedaluwarsa dan melewatkan proses yang sudah di-claim proses lain", async () => {
    const now = new Date("2026-12-21T01:00:00.000Z");
    const startAt = new Date("2026-12-21T04:00:00.000Z");

    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        replacementProcessId: "rp-stale",
        assignmentId: 201,
        triggerType: "PERMISSION",
        status: "PROCESSING",
        nextRetryAt: null,
        processLockUntil: new Date("2026-12-21T00:55:00.000Z"),
        startAt,
      },
      {
        replacementProcessId: "rp-locked",
        assignmentId: 202,
        triggerType: "ACTIVITY_CONFLICT",
        status: "PENDING",
        nextRetryAt: null,
        processLockUntil: null,
        startAt,
      },
    ]);

    // Proses 1: claim ditolak karena assignment masih dipegang proses lain (simulasi race)
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 201 })
      .mockResolvedValueOnce({ assignmentId: 202 });

    txMock.$queryRaw
      // rp-stale: sudah diambil proses lain pada detik terakhir
      .mockResolvedValueOnce([
        {
          id: 201,
          startAt,
          replacementOwnerProcessId: "rp-other",
          replacementLockUntil: new Date("2026-12-21T01:05:00.000Z"),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "rp-stale",
          assignmentId: 201,
          status: "PROCESSING",
          nextRetryAt: null,
          processLockUntil: new Date("2026-12-21T00:55:00.000Z"),
        },
      ])
      // rp-locked: sudah berstatus REPLACED (mencegah duplicate replacement)
      .mockResolvedValueOnce([
        {
          id: 202,
          startAt,
          replacementOwnerProcessId: null,
          replacementLockUntil: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "rp-locked",
          assignmentId: 202,
          status: "REPLACED",
          nextRetryAt: null,
          processLockUntil: null,
        },
      ]);

    const result = await runReplacementWorker(
      createReplacementWorkerPersistence(),
      createReplacementOrchestratorDependencies(),
      { now },
    );

    expect(result).toEqual({
      status: "COMPLETED",
      totalDue: 2,
      claimed: 0,
      replaced: 0,
      waitingForRetry: 0,
      releasedWithoutReplacement: 0,
      superseded: 0,
      lockLost: 0,
      waitingForCutoff: 0,
      skipped: 2,
      failed: 0,
      errors: [],
    });
  });

  it("dapat memulai dan menghentikan startReplacementWorkerRuntime tanpa error", () => {
    const stop = startReplacementWorkerRuntime({
      pollIntervalMs: 60_000,
      runImmediately: false,
    });

    expect(typeof stop).toBe("function");
    stop();
  });

  it("createReplacementWorkerRunner meneruskan now secara konsisten saat recovery lock kedaluwarsa hingga RELEASED_WITHOUT_REPLACEMENT pada cutoff H-15", async () => {
    const pastNow = new Date("2025-01-10T01:45:00.000Z"); // H-15 tepat di masa lalu
    const startAt = new Date("2025-01-10T02:00:00.000Z");
    const endAt = new Date("2025-01-10T03:00:00.000Z");

    let capturedProcessLockToken = "";
    let capturedReplacementLockToken = "";

    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        replacementProcessId: "rp-cutoff",
        assignmentId: 301,
        triggerType: "PERMISSION",
        status: "PROCESSING",
        nextRetryAt: null,
        processLockUntil: new Date("2025-01-10T01:40:00.000Z"),
        startAt,
      },
    ]);

    txMock.replacementProcess.update.mockImplementation(
      async (args: { data?: { processLockToken?: string } }) => {
        if (args.data?.processLockToken) {
          capturedProcessLockToken = args.data.processLockToken;
        }
        return {};
      },
    );

    txMock.assignment.update.mockImplementation(
      async (args: { data?: { replacementLockToken?: string } }) => {
        if (args.data?.replacementLockToken) {
          capturedReplacementLockToken = args.data.replacementLockToken;
        }
        return {};
      },
    );

    txMock.assignment.updateMany.mockResolvedValue({ count: 1 });
    txMock.permission.updateMany.mockResolvedValue({ count: 1 });
    txMock.user.findFirst.mockResolvedValue({ id: 9001 });

    // 1. claimReplacementProcess
    txMock.replacementProcess.findUnique.mockResolvedValueOnce({
      assignmentId: 301,
    });
    txMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 301,
          startAt,
          replacementOwnerProcessId: "rp-cutoff",
          replacementLockUntil: new Date("2025-01-10T01:40:00.000Z"),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: "rp-cutoff",
          assignmentId: 301,
          status: "PROCESSING",
          nextRetryAt: null,
          processLockUntil: new Date("2025-01-10T01:40:00.000Z"),
        },
      ]);

    const makeActiveLockedProcess = () => ({
      id: "rp-cutoff",
      assignmentId: 301,
      permissionId: 55,
      triggerType: "PERMISSION",
      status: "PROCESSING",
      processLockToken: capturedProcessLockToken,
      processLockUntil: new Date(pastNow.getTime() + 60_000),
      technicalRetryMentorId: null,
      technicalRetryCount: 0,
      technicalRecoveryPending: false,
      permission: {
        id: 55,
        status: "REPLACEMENT_PENDING",
      },
      assignment: {
        id: 301,
        mentorId: 10,
        startAt,
        endAt,
        status: "ACCEPTED",
        replacementOwnerProcessId: "rp-cutoff",
        replacementLockToken: capturedReplacementLockToken,
        replacementLockUntil: new Date(pastNow.getTime() + 60_000),
        student: {
          id: 1,
          userId: 1001,
          user: { fullName: "Mahasiswa A" },
        },
        mentor: {
          id: 10,
          userId: 2010,
          user: { fullName: "Mentor Lama" },
        },
      },
      candidateSnapshot: null,
    });

    // 2. revalidateReplacementContext
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 301 })
      .mockImplementationOnce(async () => makeActiveLockedProcess());
    txMock.$queryRaw
      .mockResolvedValueOnce([{ id: 301 }])
      .mockResolvedValueOnce([{ id: "rp-cutoff" }]);

    // 3. releaseAssignmentMentorWithoutReplacement (cutoff H-15 tercapai)
    txMock.replacementProcess.findUnique
      .mockResolvedValueOnce({ assignmentId: 301 })
      .mockImplementationOnce(async () => makeActiveLockedProcess());
    txMock.$queryRaw
      .mockResolvedValueOnce([{ id: 301 }])
      .mockResolvedValueOnce([{ id: "rp-cutoff" }]);

    const runner = createReplacementWorkerRunner({ now: pastNow });
    const result = await runner();

    expect(result).toEqual({
      status: "COMPLETED",
      totalDue: 1,
      claimed: 1,
      replaced: 0,
      waitingForRetry: 0,
      releasedWithoutReplacement: 1,
      superseded: 0,
      lockLost: 0,
      waitingForCutoff: 0,
      skipped: 0,
      failed: 0,
      errors: [],
    });
  });
});
